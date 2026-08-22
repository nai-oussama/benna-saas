import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { EmailNotVerifiedException } from '../exceptions/email-not-verified.exception';
import { ALLOW_UNVERIFIED_KEY } from '../decorators/allow-unverified.decorator';
import { SafeUser } from '../../users/safe-user';

/**
 * Registered globally (APP_GUARD in AppModule), between JwtAuthGuard —
 * which populates request.user — and RolesGuard. Refuses every
 * authenticated route to an account whose address has not been
 * confirmed, unless the route carries @AllowUnverified().
 *
 * This is the second lock, not the first. No token is minted for an
 * unverified account at all (see AuthService.login), so in normal
 * operation nothing ever reaches this guard unverified. It exists for
 * the cases where that reasoning could quietly stop holding: a token
 * issued before verification became mandatory, a future code path that
 * signs a payload without going through login(), or an account whose
 * verification is revoked while a session is live. "No route mints the
 * token" is an argument that has to be re-made every time somebody adds
 * a route; this is a fact that holds regardless.
 *
 * Public routes are skipped, and so is any request that arrives without
 * a staff user — customer-facing endpoints authenticate with a session
 * cookie instead (see CustomerSessionGuard) and have no email to
 * confirm.
 */
@Injectable()
export class EmailVerifiedGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const allowUnverified = this.reflector.getAllAndOverride<boolean>(
      ALLOW_UNVERIFIED_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (allowUnverified) {
      return true;
    }

    const request = context.switchToHttp().getRequest<{ user?: SafeUser }>();
    const user = request.user;

    // No staff user means either a @Public() route or a customer
    // session. Neither is this guard's business — JwtAuthGuard has
    // already decided whether the route was allowed to be reached
    // without a staff token.
    if (!user) {
      return true;
    }

    if (!user.emailVerifiedAt) {
      throw new EmailNotVerifiedException();
    }

    return true;
  }
}
