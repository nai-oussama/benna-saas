import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { CustomerSessionPayload } from '../../customer-session/customer-session.service';

/**
 * Pulls the verified customer session off the request — populated by
 * CustomerSessionGuard. Only valid on routes guarded by it (Menu view,
 * Cart); never present on staff-authenticated or @Public()-only routes.
 */
export const CurrentCustomerSession = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): CustomerSessionPayload => {
    const request = ctx
      .switchToHttp()
      .getRequest<{ customerSession: CustomerSessionPayload }>();
    return request.customerSession;
  },
);
