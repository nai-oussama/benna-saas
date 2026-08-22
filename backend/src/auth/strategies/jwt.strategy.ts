import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { AppConfig } from '../../config/configuration';
import { AuthenticatedUser, toSafeUser } from '../../users/safe-user';
import { UsersService } from '../../users/users.service';

/**
 * The one algorithm staff tokens are signed and verified with. Exported
 * so the WebSocket path pins the same value instead of a copy of it.
 */
export const STAFF_TOKEN_ALGORITHM = 'HS256' as const;

export interface JwtPayload {
  sub: string;
  restaurantId: string | null;
  role: string;
  /**
   * The Owner this session is being acted out by, when it was opened
   * through "sign in as" rather than by signing in (see
   * AuthService.impersonate). Named after RFC 8693's `act` claim, which
   * means exactly this. Absent on every ordinary token.
   */
  act?: string;
  /** Issued-at, in seconds — added by jsonwebtoken, not by us. Read here
   * to reject tokens older than the account's last password change. */
  iat?: number;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    configService: ConfigService<AppConfig, true>,
    private readonly usersService: UsersService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: configService.get('jwt.secret', { infer: true }),
      // Pinned rather than inferred. jsonwebtoken already refuses
      // `alg: none` and asymmetric algorithms when the key is a string,
      // so this changes no behaviour today — it just stops that
      // guarantee from depending on a library default.
      algorithms: [STAFF_TOKEN_ALGORITHM],
    });
  }

  // Re-checked against the DB on every request rather than trusting the
  // decoded payload: a deleted/deactivated staff user must lose access
  // immediately, not merely once their existing token happens to expire.
  async validate(payload: JwtPayload): Promise<AuthenticatedUser> {
    const user = await this.usersService.findById(payload.sub);

    if (!user) {
      throw new UnauthorizedException('User no longer exists');
    }

    if (isIssuedBeforeCutoff(payload.iat, user.passwordChangedAt)) {
      throw new UnauthorizedException(
        'Your password was changed. Please sign in again.',
      );
    }

    // Checked after the password cutoff so the message stays specific:
    // both refuse the token, but "your password was changed" tells a
    // user something different from "you signed out", and whichever
    // happened more recently is the one worth naming.
    if (isIssuedBeforeCutoff(payload.iat, user.sessionsRevokedAt)) {
      throw new UnauthorizedException('You are signed out. Please sign in.');
    }

    return {
      ...toSafeUser(user),
      impersonatedBy: payload.act ?? null,
    };
  }
}

/**
 * Whether a token predates a moment that invalidated it.
 *
 * Two things set such a moment, and both work the same way: replacing a
 * password (`User.passwordChangedAt`, see UsersService.setPassword) and
 * signing out (`User.sessionsRevokedAt`, see UsersService.revokeSessions).
 * Either way a token minted before it is refused even though its
 * signature and expiry are both perfectly good — which is what makes
 * "reset the password" and "log out" mean anything at all against a
 * stateless JWT.
 *
 * Compared at whole-second resolution because that is all `iat` carries.
 * The rounding is deliberately generous — a token issued in the same
 * second as the cutoff survives — since the alternative would reject the
 * fresh token handed back by the reset itself, whose `iat` truncates to
 * just before the millisecond-precise timestamp that triggered it. The
 * same generosity is why logout must not immediately re-issue: see
 * AuthService.logout.
 *
 * Exported because the REST strategy is not the only place a staff token
 * is presented: RealtimeGateway accepts one over the WebSocket too, and
 * a session evicted here that survived there would make both mechanisms
 * only half true (see handleKitchenSubscribe).
 */
export function isIssuedBeforeCutoff(
  issuedAtSeconds: number | undefined,
  cutoff: Date | null,
): boolean {
  if (!cutoff) {
    return false;
  }

  // A token with no `iat` can't be dated, so it can't be shown to
  // predate the cutoff — but an account that has had a password change
  // or a sign-out is exactly where guessing wrong is expensive, so
  // refuse it.
  if (issuedAtSeconds === undefined) {
    return true;
  }

  return issuedAtSeconds < Math.floor(cutoff.getTime() / 1000);
}
