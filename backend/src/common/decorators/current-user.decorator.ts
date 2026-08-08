import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { SafeUser } from '../../users/safe-user';

/**
 * Pulls the authenticated staff user off the request — populated by
 * JwtStrategy.validate() for every non-public route. Never used on
 * @Public() routes, where request.user doesn't exist.
 */
export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): SafeUser => {
    const request = ctx.switchToHttp().getRequest<{ user: SafeUser }>();
    return request.user;
  },
);
