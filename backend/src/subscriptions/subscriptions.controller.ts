import {
  Controller,
  ForbiddenException,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Res,
  UploadedFile,
  UseInterceptors,
  Body,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { StaffRole } from '@prisma/client';
import type { SubscriptionEvent } from '@prisma/client';
import type { Response } from 'express';
import { memoryStorage } from 'multer';
import { AllowWithoutSubscription } from '../common/decorators/allow-without-subscription.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import type { SafeUser } from '../users/safe-user';
import { BillingPlanService } from './billing-plan';
import type { PlanView } from './billing-plan';
import { SubmitPaymentDto } from './dto/submit-payment.dto';
import type { PaymentView } from './payment-view';
import { PaymentsService } from './payments.service';
import { sendProof } from './send-proof';
import { toSubscriptionView } from './subscription-view';
import type { SubscriptionView } from './subscription-view';
import { SubscriptionsService } from './subscriptions.service';
import type { EventActor } from './subscriptions.service';

// Submitting a receipt writes a row, stores a file and puts work on a
// human's desk. Legitimately it happens once a month; anything faster is
// a stuck retry loop or somebody filling the review queue with junk.
// Deliberately far tighter than the general upload budget.
const SUBMIT_THROTTLE_TTL_MS = 60 * 60_000;
const SUBMIT_THROTTLE_LIMIT = 5;

/**
 * The Owner's own billing: what the plan costs, where the subscription
 * stands, and the receipts they have submitted for it.
 *
 * Every route here carries @AllowWithoutSubscription. That is the whole
 * point of the controller — an expired restaurant must be able to reach
 * the page that lets it stop being expired, and gating billing behind
 * being paid up would be a locked door with the key inside.
 *
 * Scoping is by the caller's own token, never by a restaurant id in the
 * URL: there is no route here that names a restaurant, so there is no
 * route an Owner can point at somebody else's subscription. Payments are
 * looked up with `findForRestaurantOrThrow`, which folds tenancy into
 * the existence check.
 */
@Roles(StaffRole.OWNER)
@AllowWithoutSubscription()
@Controller('subscriptions')
export class SubscriptionsController {
  constructor(
    private readonly subscriptions: SubscriptionsService,
    private readonly payments: PaymentsService,
    private readonly plan: BillingPlanService,
  ) {}

  /** The price list and the official EDahabia instructions. */
  @Get('plan')
  getPlan(): PlanView {
    return this.plan.view();
  }

  @Get('me')
  async mine(@CurrentUser() user: SafeUser): Promise<SubscriptionView> {
    const restaurantId = restaurantOf(user);
    const resolved = await this.subscriptions.resolve(restaurantId);
    const payments = await this.payments.listForRestaurant(restaurantId);

    return toSubscriptionView(
      resolved,
      this.plan.view(),
      this.plan.amountDue,
      payments,
    );
  }

  @Get('payments')
  listPayments(@CurrentUser() user: SafeUser): Promise<PaymentView[]> {
    return this.payments.listForRestaurant(restaurantOf(user));
  }

  /**
   * The audit trail, as far as it concerns this restaurant. Owners see
   * what happened to their own subscription — including who approved or
   * rejected what and when — which is the same record the admin sees,
   * scoped to them.
   */
  @Get('history')
  history(@CurrentUser() user: SafeUser): Promise<SubscriptionEvent[]> {
    return this.subscriptions.history(restaurantOf(user));
  }

  /**
   * Submit an EDahabia receipt.
   *
   * Multipart, held in memory: the bytes are rejected unless they really
   * are a PNG/JPEG/WebP, and a file that was never written to disk can't
   * be left lying there when it fails that check — the same reasoning as
   * UploadsController.
   *
   * Note what this endpoint cannot do. It creates a PENDING payment and
   * nothing else; no subscription changes state anywhere in its call
   * graph. Activation lives on the admin's approve route, behind
   * @Roles(SYSTEM_ADMIN).
   */
  @Throttle({
    default: { ttl: SUBMIT_THROTTLE_TTL_MS, limit: SUBMIT_THROTTLE_LIMIT },
  })
  @Post('payments')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      // Read from process.env for the same reason as UploadsController:
      // interceptor options are evaluated at class-definition time,
      // before the DI container exists. PaymentProofsService re-checks
      // the same limit through ConfigService, and that check is the
      // authoritative one.
      limits: {
        fileSize: parseInt(
          process.env.PAYMENT_PROOF_MAX_BYTES ?? '5242880',
          10,
        ),
        files: 1,
      },
    }),
  )
  submitPayment(
    @CurrentUser() user: SafeUser,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body() dto: SubmitPaymentDto,
  ): Promise<PaymentView> {
    return this.payments.submit(restaurantOf(user), actorOf(user), file, dto);
  }

  /**
   * The Owner's own receipt, streamed back.
   *
   * Not a static file and not a public URL — see PaymentProofsService.
   * The payment is fetched with the caller's restaurant folded into the
   * lookup, so another restaurant's receipt is a 404 here, not a 403.
   */
  @Get('payments/:id/proof')
  async proof(
    @CurrentUser() user: SafeUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Res() response: Response,
  ): Promise<void> {
    const payment = await this.payments.findForRestaurantOrThrow(
      restaurantOf(user),
      id,
    );

    sendProof(response, await this.payments.proofOf(payment));
  }
}

/**
 * The Owner's restaurant, or a refusal.
 *
 * @Roles(OWNER) already excludes SYSTEM_ADMIN, whose restaurantId is
 * null — this exists so the null is impossible by construction rather
 * than by reading the decorator, and so a future role change can't
 * silently turn "my subscription" into "some restaurant's".
 */
function restaurantOf(user: SafeUser): string {
  if (!user.restaurantId) {
    throw new ForbiddenException(
      'This account is not attached to a restaurant.',
    );
  }

  return user.restaurantId;
}

export function actorOf(user: SafeUser): EventActor {
  return { id: user.id, email: user.email, role: user.role };
}
