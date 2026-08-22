import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { AuthenticatedUser } from '../../users/safe-user';

/**
 * Pulls the authenticated staff user off the request — populated by
 * JwtStrategy.validate() for every non-public route. Never used on
 * @Public() routes, where request.user doesn't exist.
 *
 * Typed as AuthenticatedUser because that is what the strategy actually
 * attaches. Almost every route annotates the parameter as the narrower
 * SafeUser and simply ignores the extra `impersonatedBy` field; the ones
 * that care about who is really behind the session ask for the wider
 * type (see StaffCredentialsController).
 */
export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthenticatedUser => {
    const request = ctx.switchToHttp().getRequest<{
      user: AuthenticatedUser;
    }>();
    return request.user;
  },
);
