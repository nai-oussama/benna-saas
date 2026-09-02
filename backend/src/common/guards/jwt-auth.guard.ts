import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { SupabaseAuthStrategy } from '../../auth/strategies/supabase.strategy';
import { AuthenticatedUser } from '../../users/safe-user';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';

/**
 * Registered globally (APP_GUARD in AppModule) — every route requires a
 * valid staff token by default. @Public() is the only opt-out, used for
 * routes that must be reachable without one (staff login, the QR-scan
 * and customer-facing endpoints).
 *
 * No longer a Passport `AuthGuard('jwt')`. Passport earned its place
 * when the token was an HS256 JWT with a static secret and
 * `passport-jwt` did extraction and verification for free; it earns
 * nothing once verification is a JWKS lookup that may also be an
 * impersonation token, since all of that has to be written by hand
 * either way. What it cost was a layer that could only be reached from
 * an HTTP guard — and the WebSocket gateway needs exactly the same
 * check. Both now call SupabaseAuthStrategy, so the two cannot drift.
 *
 * The name is kept so the global registration and every reference to it
 * stay put; what it guards is a Supabase session rather than a JWT we
 * signed.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly auth: SupabaseAuthStrategy,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (isPublic) {
      return true;
    }

    const request = context
      .switchToHttp()
      .getRequest<Request & { user?: AuthenticatedUser }>();

    // Attached under `user` because that is the name every downstream
    // consumer already reads — @CurrentUser, RolesGuard,
    // EmailVerifiedGuard, SubscriptionGuard and the exception filter.
    request.user = await this.auth.authenticateHeader(
      request.headers.authorization,
    );

    // Nothing catches or re-shapes what authenticateHeader throws, and
    // that is deliberate. It raises UnauthorizedException for every
    // rejection — bad signature, expired, unknown user, revoked session,
    // or a JWKS endpoint we could not reach — and a guard that turned
    // the last of those into a pass would be the one bug worth never
    // writing.
    return true;
  }
}
