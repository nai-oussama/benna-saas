import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { StaffRole } from '@prisma/client';
import { SubscriptionsService } from '../../subscriptions/subscriptions.service';
import { SafeUser } from '../../users/safe-user';
import { ALLOW_WITHOUT_SUBSCRIPTION_KEY } from '../decorators/allow-without-subscription.decorator';

/**
 * Refuses paid features to a restaurant whose trial or paid period has
 * run out — with a 402 that names the problem, so the frontend can send
 * the Owner to the subscription page instead of showing a shrug.
 *
 * Registered globally (APP_GUARD in AppModule), last in the chain:
 * JwtAuthGuard has already established *who* is asking, EmailVerifiedGuard
 * that their address is confirmed, and RolesGuard that their role permits
 * the route. Only then is "and is this restaurant paid up?" a sensible
 * question — a Kitchen Staff account poking at an Owner route should be
 * told about the role, not about the invoice.
 *
 * What it does **not** do is as important as what it does:
 *
 *   - Nothing is deleted, hidden or migrated when a subscription lapses.
 *     The menu, the orders and the history are all still there, and come
 *     straight back when a payment is approved. The API stops acting;
 *     the data stays put.
 *   - Requests with no staff user pass through untouched. Public routes
 *     and customer-session routes have no `restaurantId` on the request
 *     to check, and the customer-facing surface is gated where the
 *     restaurant is actually known instead — QR scan and order creation
 *     (see QrService and OrdersService).
 *   - SYSTEM_ADMIN passes through: it has no restaurant of its own, and
 *     it is the role that fixes billing problems.
 */
@Injectable()
export class SubscriptionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly subscriptions: SubscriptionsService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const allowed = this.reflector.getAllAndOverride<boolean>(
      ALLOW_WITHOUT_SUBSCRIPTION_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (allowed) {
      return true;
    }

    const request = context.switchToHttp().getRequest<{ user?: SafeUser }>();
    const user = request.user;

    if (!user || user.role === StaffRole.SYSTEM_ADMIN || !user.restaurantId) {
      return true;
    }

    await this.subscriptions.assertEntitled(user.restaurantId);

    return true;
  }
}
