import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import { StaffRole } from '@prisma/client';
import type { SubscriptionEvent } from '@prisma/client';
import type { Response } from 'express';
import { AllowWithoutSubscription } from '../common/decorators/allow-without-subscription.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import type { SafeUser } from '../users/safe-user';
import { ListPaymentsQueryDto } from './dto/list-payments-query.dto';
import { RejectPaymentDto } from './dto/reject-payment.dto';
import { SuspendSubscriptionDto } from './dto/suspend-subscription.dto';
import type { AdminPaymentView } from './payment-view';
import { PaymentsService } from './payments.service';
import { sendProof } from './send-proof';
import { actorOf } from './subscriptions.controller';
import { BillingAdminService } from './billing-admin.service';
import type { AdminSubscriptionView } from './billing-admin.service';
import { SubscriptionsService } from './subscriptions.service';

/**
 * Platform-side payment review: the queue, the evidence, and the two
 * decisions.
 *
 * `@Roles(SYSTEM_ADMIN)` on the class is the entire access-control story
 * for approvals, and it is enforced by the global RolesGuard rather than
 * by anything in these methods — an Owner reaching for /admin/payments,
 * with or without a payment id belonging to their own restaurant, is
 * refused before a service is touched. There is deliberately no other
 * route in the API that can move a payment out of PENDING.
 *
 * @AllowWithoutSubscription because a SYSTEM_ADMIN has no restaurant and
 * therefore no subscription; the guard would have nothing to check.
 */
@Roles(StaffRole.SYSTEM_ADMIN)
@AllowWithoutSubscription()
@Controller('admin')
export class AdminBillingController {
  constructor(
    private readonly payments: PaymentsService,
    private readonly subscriptions: SubscriptionsService,
    private readonly billingAdmin: BillingAdminService,
  ) {}

  /** The review queue. `?status=PENDING` is what the admin page opens
   * with; omitting it returns the full history. */
  @Get('payments')
  listPayments(
    @Query() query: ListPaymentsQueryDto,
  ): Promise<AdminPaymentView[]> {
    return this.payments.listForAdmin(query.status);
  }

  @Get('payments/:id')
  getPayment(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<AdminPaymentView> {
    return this.payments.findForAdminOrThrow(id);
  }

  /** The receipt itself, streamed under the same private-document
   * headers the Owner's copy gets (see sendProof). */
  @Get('payments/:id/proof')
  async proof(
    @Param('id', ParseUUIDPipe) id: string,
    @Res() response: Response,
  ): Promise<void> {
    const payment = await this.payments.findByIdOrThrow(id);

    sendProof(response, await this.payments.proofOf(payment));
  }

  /**
   * Approve — the only path in the system from money to access. Extends
   * the paid period and moves the subscription to ACTIVE, both inside
   * one transaction with the audit rows.
   */
  @HttpCode(HttpStatus.OK)
  @Post('payments/:id/approve')
  approve(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: SafeUser,
  ): Promise<AdminPaymentView> {
    return this.payments.approve(id, actorOf(user));
  }

  /** Reject, with a reason the Owner will read on their subscription
   * page. Leaves the subscription untouched. */
  @HttpCode(HttpStatus.OK)
  @Post('payments/:id/reject')
  reject(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectPaymentDto,
    @CurrentUser() user: SafeUser,
  ): Promise<AdminPaymentView> {
    return this.payments.reject(id, actorOf(user), dto.reason);
  }

  /** Every restaurant and where its subscription stands — the platform
   * view of who is on trial, who is paying and who has lapsed. */
  @Get('subscriptions')
  listSubscriptions(): Promise<AdminSubscriptionView[]> {
    return this.billingAdmin.listSubscriptions();
  }

  @Get('subscriptions/:restaurantId/history')
  history(
    @Param('restaurantId', ParseUUIDPipe) restaurantId: string,
  ): Promise<SubscriptionEvent[]> {
    return this.subscriptions.history(restaurantId);
  }

  /**
   * Switch a restaurant off independently of its dates — abuse, a
   * disputed transfer, a chargeback. Reversible by the same route, and
   * both directions are recorded against the admin who did it.
   */
  @HttpCode(HttpStatus.OK)
  @Post('subscriptions/:restaurantId/suspend')
  async suspend(
    @Param('restaurantId', ParseUUIDPipe) restaurantId: string,
    @Body() dto: SuspendSubscriptionDto,
    @CurrentUser() user: SafeUser,
  ): Promise<AdminSubscriptionView> {
    await this.subscriptions.setSuspended(
      restaurantId,
      true,
      actorOf(user),
      dto.reason,
    );

    return this.billingAdmin.subscriptionOf(restaurantId);
  }

  @HttpCode(HttpStatus.OK)
  @Post('subscriptions/:restaurantId/reinstate')
  async reinstate(
    @Param('restaurantId', ParseUUIDPipe) restaurantId: string,
    @Body() dto: SuspendSubscriptionDto,
    @CurrentUser() user: SafeUser,
  ): Promise<AdminSubscriptionView> {
    await this.subscriptions.setSuspended(
      restaurantId,
      false,
      actorOf(user),
      dto.reason,
    );

    return this.billingAdmin.subscriptionOf(restaurantId);
  }
}
