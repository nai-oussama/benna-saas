import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  Payment,
  PaymentMethod,
  PaymentStatus,
  Prisma,
  SubscriptionEventType,
} from '@prisma/client';
import { PrismaService } from '../database';
import { BillingPlanService } from './billing-plan';
import { addMonths } from './billing-period.util';
import { SubmitPaymentDto } from './dto/submit-payment.dto';
import {
  AdminPaymentView,
  PaymentView,
  toAdminPaymentView,
  toPaymentView,
} from './payment-view';
import { IncomingFile, PaymentProofsService } from './payment-proofs.service';
import { EventActor, SubscriptionsService } from './subscriptions.service';

/** The parties the admin queue displays, selected once. */
const ADMIN_INCLUDE = {
  restaurant: { select: { id: true, name: true, phone: true } },
  submittedBy: { select: { id: true, name: true, email: true } },
  reviewedBy: { select: { id: true, name: true, email: true } },
} satisfies Prisma.PaymentInclude;

/**
 * Manual EDahabia payments: an Owner submits a receipt, a platform admin
 * decides.
 *
 * The rule the whole design turns on is that **uploading a receipt
 * activates nothing**. A submission creates a PENDING row and an audit
 * event, and that is all it can ever do — no code path moves a
 * subscription to ACTIVE except approve(), which is reachable only from
 * a SYSTEM_ADMIN route. A convincing screenshot is evidence for a human,
 * not an instruction to the system.
 *
 * Everything about the money is likewise decided here, not sent by the
 * client: the amount and the period come from BillingPlanService, the
 * status is never accepted from a request body (the DTO has no such
 * field), and the currency is the platform's. All the client contributes
 * is a file and, optionally, the reference number printed on its
 * receipt.
 */
@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly subscriptions: SubscriptionsService,
    private readonly proofs: PaymentProofsService,
    private readonly plan: BillingPlanService,
  ) {}

  /**
   * Records a payment the Owner says they have made.
   *
   * One pending payment at a time, per restaurant. Without that rule the
   * obvious accident (double-clicking Submit) and the obvious abuse
   * (flooding the review queue with receipts) look identical to the
   * admin who has to read them, and a second submission tells them
   * nothing the first didn't. An Owner who uploaded the wrong image is
   * not stuck: the admin rejects it, and the rejection re-opens the
   * slot immediately.
   */
  async submit(
    restaurantId: string,
    actor: EventActor,
    file: IncomingFile | undefined,
    dto: SubmitPaymentDto,
  ): Promise<PaymentView> {
    const { subscription } = await this.subscriptions.resolve(restaurantId);

    const pending = await this.prisma.payment.findFirst({
      where: { restaurantId, status: PaymentStatus.PENDING },
    });

    if (pending) {
      throw new ConflictException(
        'A payment is already awaiting review. You can submit a new receipt if it is rejected.',
      );
    }

    const reference = dto.transactionReference?.trim() || null;

    if (reference) {
      // The same reference number twice is either a mistake or an
      // attempt to reuse one receipt for two months. Both deserve the
      // same answer, and rejecting it here keeps the admin from having
      // to notice it by eye.
      //
      // Checked across every restaurant, not just this one. A reference
      // identifies a single transfer of money in EDahabia's records, so
      // its uniqueness is global — and scoping the lookup to the caller
      // left the more valuable abuse open: submit a receipt for one
      // restaurant, then submit the *same* receipt and reference for a
      // second, and the check that exists to stop one payment buying two
      // months instead lets it buy two subscriptions. The admin reading
      // the queue sees a genuine transfer and a plausible image both
      // times, and has nothing to notice.
      const reused = await this.prisma.payment.findFirst({
        where: {
          transactionReference: reference,
          status: { in: [PaymentStatus.PENDING, PaymentStatus.APPROVED] },
        },
        select: { restaurantId: true },
      });

      if (reused) {
        // Deliberately does not say whose. Which restaurant already
        // claimed a reference is not this caller's business, and an
        // Owner who could learn it would have a way to probe for other
        // tenants' payment activity.
        throw new ConflictException(
          'That transaction reference has already been submitted.',
        );
      }
    }

    // Stored before the row is created, so a rejected file (wrong type,
    // too large) never produces a payment record at all.
    const proof = await this.proofs.store(file);

    const payment = await this.prisma.$transaction(async (tx) => {
      const created = await tx.payment.create({
        data: {
          restaurantId,
          subscriptionId: subscription.id,
          // Server-side, from the plan — never from the request.
          amount: new Prisma.Decimal(this.plan.amountDue),
          currency: this.plan.currency,
          method: PaymentMethod.EDAHABIA,
          status: PaymentStatus.PENDING,
          periodMonths: this.plan.periodMonths,
          proofFileName: proof.fileName,
          proofMimeType: proof.mimeType,
          proofBytes: proof.bytes,
          transactionReference: reference,
          submittedById: actor.id,
        },
      });

      await this.subscriptions.record(tx, {
        restaurantId,
        subscriptionId: subscription.id,
        paymentId: created.id,
        type: SubscriptionEventType.PAYMENT_SUBMITTED,
        actor,
        detail: reference
          ? `Receipt submitted (reference ${reference}).`
          : 'Receipt submitted.',
        metadata: {
          amount: created.amount.toString(),
          currency: created.currency,
        },
      });

      return created;
    });

    return toPaymentView(payment);
  }

  /** This restaurant's own payments, newest first. */
  async listForRestaurant(restaurantId: string): Promise<PaymentView[]> {
    const payments = await this.prisma.payment.findMany({
      where: { restaurantId },
      orderBy: { submittedAt: 'desc' },
    });

    return payments.map(toPaymentView);
  }

  /**
   * A payment, but only if it belongs to the given restaurant.
   *
   * Existence and tenancy are one check, so a payment id belonging to
   * another restaurant is indistinguishable from one that never existed
   * — the same non-disclosure rule as assertTenantAccess, and the reason
   * a stolen id can't be used to confirm that a competitor paid.
   */
  async findForRestaurantOrThrow(
    restaurantId: string,
    paymentId: string,
  ): Promise<Payment> {
    const payment = await this.prisma.payment.findFirst({
      where: { id: paymentId, restaurantId },
    });

    if (!payment) {
      throw new NotFoundException('Payment not found');
    }

    return payment;
  }

  /** The admin review queue. Pending first by default, oldest first —
   * whoever has been waiting longest gets reviewed first. */
  async listForAdmin(status?: PaymentStatus): Promise<AdminPaymentView[]> {
    const payments = await this.prisma.payment.findMany({
      where: status ? { status } : {},
      include: ADMIN_INCLUDE,
      orderBy:
        status === PaymentStatus.PENDING
          ? { submittedAt: 'asc' }
          : { submittedAt: 'desc' },
    });

    return payments.map(toAdminPaymentView);
  }

  async findForAdminOrThrow(paymentId: string): Promise<AdminPaymentView> {
    return toAdminPaymentView(await this.loadOrThrow(paymentId));
  }

  /**
   * Any payment, by id, with no tenancy filter — for SYSTEM_ADMIN routes
   * only. Every other caller must use findForRestaurantOrThrow, which
   * cannot be pointed at another restaurant's record.
   */
  async findByIdOrThrow(paymentId: string): Promise<Payment> {
    return this.loadOrThrow(paymentId);
  }

  /** The receipt bytes, for a caller the controller has already
   * authorized. */
  async proofOf(payment: Payment) {
    return this.proofs.read(payment.proofFileName, payment.proofMimeType);
  }

  /**
   * Approve: the one path that turns money into access.
   *
   * The status change is a compare-and-set on PENDING, so two admins
   * clicking Approve on the same receipt produce one approval and one
   * extension — the loser is told it has already been reviewed rather
   * than silently buying the restaurant a second month.
   */
  async approve(
    paymentId: string,
    actor: EventActor,
    now: Date = new Date(),
  ): Promise<AdminPaymentView> {
    const payment = await this.loadOrThrow(paymentId);

    this.assertPending(payment);

    const { subscription } = await this.subscriptions.resolve(
      payment.restaurantId,
      now,
    );

    // Renewing early keeps the unused days; renewing after a lapse
    // starts today. See SubscriptionsService.extendPaidPeriod.
    const from =
      subscription.expiresAt && subscription.expiresAt.getTime() > now.getTime()
        ? subscription.expiresAt
        : now;
    const until = addMonths(from, payment.periodMonths);

    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.payment.updateMany({
        where: { id: payment.id, status: PaymentStatus.PENDING },
        data: {
          status: PaymentStatus.APPROVED,
          reviewedById: actor.id,
          reviewedAt: now,
          rejectionReason: null,
        },
      });

      if (count === 0) {
        throw new ConflictException('This payment has already been reviewed.');
      }

      await this.subscriptions.extendPaidPeriod(tx, subscription, until, now);

      await this.subscriptions.record(tx, {
        restaurantId: payment.restaurantId,
        subscriptionId: subscription.id,
        paymentId: payment.id,
        type: SubscriptionEventType.PAYMENT_APPROVED,
        actor,
        detail: `Payment of ${payment.amount.toString()} ${payment.currency} approved.`,
        metadata: {
          amount: payment.amount.toString(),
          currency: payment.currency,
        },
      });

      await this.subscriptions.record(tx, {
        restaurantId: payment.restaurantId,
        subscriptionId: subscription.id,
        paymentId: payment.id,
        type: SubscriptionEventType.SUBSCRIPTION_ACTIVATED,
        actor,
        detail: `Subscription active until ${until.toISOString()}.`,
        metadata: { expiresAt: until.toISOString() },
      });
    });

    return this.findForAdminOrThrow(payment.id);
  }

  /**
   * Reject, with a reason the Owner will read.
   *
   * The reason is mandatory (see RejectPaymentDto) because a rejection
   * without one leaves the Owner to guess between "the image was
   * unreadable", "the amount was short" and "we never received it" —
   * three problems with three different fixes. Nothing about the
   * subscription changes: a rejected payment leaves the restaurant
   * exactly where it was, free to submit a better receipt.
   */
  async reject(
    paymentId: string,
    actor: EventActor,
    reason: string,
    now: Date = new Date(),
  ): Promise<AdminPaymentView> {
    const payment = await this.loadOrThrow(paymentId);

    this.assertPending(payment);

    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.payment.updateMany({
        where: { id: payment.id, status: PaymentStatus.PENDING },
        data: {
          status: PaymentStatus.REJECTED,
          reviewedById: actor.id,
          reviewedAt: now,
          rejectionReason: reason,
        },
      });

      if (count === 0) {
        throw new ConflictException('This payment has already been reviewed.');
      }

      await this.subscriptions.record(tx, {
        restaurantId: payment.restaurantId,
        subscriptionId: payment.subscriptionId,
        paymentId: payment.id,
        type: SubscriptionEventType.PAYMENT_REJECTED,
        actor,
        detail: reason,
      });
    });

    return this.findForAdminOrThrow(payment.id);
  }

  private assertPending(payment: Payment): void {
    if (payment.status !== PaymentStatus.PENDING) {
      throw new ConflictException(
        `This payment was already ${payment.status.toLowerCase()}.`,
      );
    }
  }

  private async loadOrThrow(paymentId: string) {
    const payment = await this.prisma.payment.findUnique({
      where: { id: paymentId },
      include: ADMIN_INCLUDE,
    });

    if (!payment) {
      throw new NotFoundException('Payment not found');
    }

    return payment;
  }
}
