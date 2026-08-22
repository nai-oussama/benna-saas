import { Module } from '@nestjs/common';
import { AdminBillingController } from './admin-billing.controller';
import { BillingAdminService } from './billing-admin.service';
import { BillingPlanService } from './billing-plan';
import { PaymentProofsService } from './payment-proofs.service';
import { PaymentsService } from './payments.service';
import { SubscriptionsController } from './subscriptions.controller';
import { SubscriptionsService } from './subscriptions.service';

/**
 * Billing: the trial, the subscription lifecycle, and manual EDahabia
 * payments.
 *
 * Exports SubscriptionsService (and the plan) rather than keeping them
 * private, because three things outside this module need them and none
 * of them should reimplement any of it:
 *   - UsersService and RestaurantsService, which provision a trial in
 *     the same transaction that creates a restaurant;
 *   - SubscriptionGuard, which asks "is this restaurant entitled?" on
 *     every tenant-scoped request;
 *   - QrService and OrdersService, which ask the same question on the
 *     customer-facing surface, where there is no staff token to read it
 *     from.
 */
@Module({
  controllers: [SubscriptionsController, AdminBillingController],
  providers: [
    SubscriptionsService,
    PaymentsService,
    PaymentProofsService,
    BillingPlanService,
    BillingAdminService,
  ],
  exports: [SubscriptionsService, BillingPlanService],
})
export class SubscriptionsModule {}
