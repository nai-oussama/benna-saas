import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { jwtVerify, SignJWT, type JWTPayload } from 'jose';
import { AppConfig } from '../config/configuration';

/**
 * The `iss` that marks a token as one of ours rather than Supabase's.
 *
 * This is what lets one verifier accept both kinds without ambiguity:
 * the issuer is read from the *unverified* payload purely to decide
 * which key to check the signature with, and the token is then fully
 * verified with that key. Claiming this issuer buys an attacker nothing
 * — it only routes them to the HS256 branch, where they still need the
 * secret. See StaffTokenVerifier.
 */
export const IMPERSONATION_ISSUER = 'benna:impersonation';

/** Pinned so verification can never be talked into another algorithm. */
export const IMPERSONATION_ALGORITHM = 'HS256' as const;

/**
 * Audience, pinned for the same reason as the issuer. Belt and braces:
 * a token signed with this secret for any other purpose (there is no
 * such purpose today) could not be replayed as a session.
 */
const IMPERSONATION_AUDIENCE = 'benna:staff';

export interface ImpersonationClaims {
  /** The employee whose account is being borrowed. */
  sub: string;
  /** The Owner behind it — RFC 8693's `act`, which means exactly this. */
  act: string;
  /** Issued-at in seconds, for the session cutoffs. */
  iat?: number;
}

/**
 * "Sign in as" tokens — the one staff credential this API still signs
 * itself after the move to Supabase Auth.
 *
 * Supabase has no impersonation primitive, and neither of the obvious
 * substitutes works:
 *
 *   - `generateLink({ type: 'magiclink' })` would mint the *employee* a
 *     genuine session. Nothing in it records that an Owner is behind the
 *     keyboard, so an order marked served under a borrowed identity
 *     would be indistinguishable from the employee having served it —
 *     the record would not merely be silent about who acted, it would
 *     positively name the wrong person.
 *   - The Custom Access Token Hook fires for whoever is actually
 *     authenticating, so it cannot mint a token for user B on user A's
 *     authority.
 *
 * So this stays custom, and stays deliberately small. The token carries
 * no role and no restaurantId: both are re-read from the database on
 * every request exactly as they are for a Supabase token, so a borrowed
 * session cannot outlive a role change or a transfer.
 *
 * It is also **unrefreshable by construction** — there is no Supabase
 * refresh token for it and nothing to exchange — which makes the
 * one-hour expiry a hard ceiling rather than a starting point, and is
 * stricter than the design it replaces.
 */
@Injectable()
export class ImpersonationTokenService {
  private readonly secret: Uint8Array;
  private readonly expiresIn: string;

  constructor(configService: ConfigService<AppConfig, true>) {
    const impersonation = configService.get('impersonation', { infer: true });
    this.secret = new TextEncoder().encode(impersonation.secret);
    this.expiresIn = impersonation.expiresIn;
  }

  /**
   * Mints a borrowed session. Callers are responsible for having
   * established that the actor may borrow this account — see
   * StaffCredentialsController and AuthService.impersonate, which own
   * the "no chaining, not yourself, same restaurant" rules.
   */
  sign(targetUserId: string, actorUserId: string): Promise<string> {
    return new SignJWT({ act: actorUserId })
      .setProtectedHeader({ alg: IMPERSONATION_ALGORITHM })
      .setSubject(targetUserId)
      .setIssuer(IMPERSONATION_ISSUER)
      .setAudience(IMPERSONATION_AUDIENCE)
      .setIssuedAt()
      .setExpirationTime(this.expiresIn)
      .sign(this.secret);
  }

  /**
   * Verifies signature, expiry, issuer, audience and algorithm, and
   * refuses anything whose claims are not the shape above.
   *
   * Throws on every failure rather than returning null — the caller
   * turns that into one indistinguishable 401, and a verifier that can
   * return a falsy "no" is a verifier somebody will eventually forget
   * to check.
   */
  async verify(token: string): Promise<ImpersonationClaims> {
    const { payload } = await jwtVerify(token, this.secret, {
      issuer: IMPERSONATION_ISSUER,
      audience: IMPERSONATION_AUDIENCE,
      algorithms: [IMPERSONATION_ALGORITHM],
    });

    return toImpersonationClaims(payload);
  }
}

/**
 * A token signed with our secret but missing `sub` or `act` is not an
 * impersonation token — it is something else that happened to be signed
 * with the same key, and treating it as a session would be exactly the
 * confusion the dedicated secret exists to prevent.
 */
function toImpersonationClaims(payload: JWTPayload): ImpersonationClaims {
  if (typeof payload.sub !== 'string' || typeof payload.act !== 'string') {
    throw new Error('Malformed impersonation token payload');
  }

  return { sub: payload.sub, act: payload.act, iat: payload.iat };
}
