import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createRemoteJWKSet, decodeJwt, errors, jwtVerify } from 'jose';
import { AppConfig } from '../../config/configuration';
import {
  ImpersonationTokenService,
  IMPERSONATION_ISSUER,
} from '../impersonation-token.service';

/**
 * What a staff token resolves to once its signature is good — the
 * identity claims, and nothing derived from them.
 *
 * Note what is *absent*: no role, no restaurantId. Both are read from
 * the database on every request instead (see SupabaseAuthStrategy and
 * RealtimeGateway.isLiveStaffSession), because a claim records where the
 * user was when the token was signed, not where they are now. A staff
 * member moved between restaurants, demoted, or deleted must lose access
 * immediately rather than whenever their token happens to expire.
 */
export interface VerifiedStaffToken {
  /** The user id — equal to both `auth.users.id` and `public.users.id`. */
  sub: string;
  /** The Owner behind a borrowed session, or null for an ordinary one. */
  act: string | null;
  /** Issued-at in seconds, checked against the session cutoffs. */
  issuedAtSeconds: number | undefined;
  /**
   * When Supabase recorded the address as confirmed, if the token says.
   * Used only to keep `public.users.emailVerifiedAt` in step; the guard
   * still reads the database column, not this.
   */
  emailConfirmedAt: Date | null;
}

/** Every rejection, indistinguishable to the caller. */
export class InvalidStaffTokenError extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = 'InvalidStaffTokenError';
  }
}

/**
 * How long a fetched key set is trusted before being re-fetched, and how
 * long to wait before re-fetching after a miss.
 *
 * Supabase's edge caches the JWKS for ten minutes anyway, so a shorter
 * local window would buy nothing but traffic. The cooldown is what stops
 * a burst of tokens signed by an unknown key — the shape a key rotation
 * takes — from turning into a burst of outbound fetches.
 */
const JWKS_CACHE_MS = 10 * 60_000;
const JWKS_COOLDOWN_MS = 30_000;

/**
 * Generous, because the cost of being wrong is asymmetric. Verification
 * fails closed, so a fetch that takes marginally too long does not slow
 * a request down — it rejects a legitimate session with a 401 that looks
 * exactly like a bad token. Measured round trips to a Supabase project
 * from a developer machine sit in the seconds, so a tight timeout here
 * turns ordinary latency into a spurious sign-out.
 */
const JWKS_TIMEOUT_MS = 15_000;

/**
 * The single place a staff token is checked, for REST and for the
 * WebSocket alike.
 *
 * There are two kinds of staff token and this accepts both:
 *
 *   - a **Supabase access token**, verified against the project's
 *     published signing keys. Your project issues ES256, so
 *     verification is asymmetric and entirely local — the key set is
 *     fetched once and cached, and no request touches the Auth server.
 *   - an **impersonation token**, signed by this API with its own
 *     secret because Supabase has no such primitive (see
 *     ImpersonationTokenService).
 *
 * Which branch a token takes is decided by reading `iss` from the
 * *unverified* payload. That is safe, and worth being explicit about
 * why: the issuer is used only to choose a key, never to grant
 * anything. A forged token claiming our impersonation issuer is routed
 * to the HS256 branch and then fails signature verification there,
 * exactly as it would have anywhere else. What this arrangement
 * prevents is the genuinely dangerous alternative — a verifier that
 * tries keys until one works, which would let an attacker who
 * compromised the weaker key mint tokens accepted on the stronger
 * path.
 *
 * Fail-closed throughout. A JWKS fetch that times out rejects the
 * request rather than admitting it: an identity provider we cannot
 * reach is a reason to stop, not a reason to trust.
 *
 * Exists as its own provider, rather than living inside the REST
 * strategy, because the WebSocket gateway needs precisely the same
 * check. Before this, the gateway verified tokens with its own inline
 * `jwt.verify` call, and the two could drift apart with nothing to
 * catch it.
 */
@Injectable()
export class StaffTokenVerifier implements OnModuleInit {
  private readonly logger = new Logger(StaffTokenVerifier.name);
  private readonly jwks: ReturnType<typeof createRemoteJWKSet>;
  private readonly jwksUrl: string;
  private readonly issuer: string;
  private readonly audience: string;

  constructor(
    configService: ConfigService<AppConfig, true>,
    private readonly impersonation: ImpersonationTokenService,
  ) {
    const supabase = configService.get('supabase', { infer: true });
    this.issuer = supabase.issuer;
    this.audience = supabase.audience;

    this.jwksUrl = supabase.jwksUrl;
    this.jwks = createRemoteJWKSet(new URL(supabase.jwksUrl), {
      cacheMaxAge: JWKS_CACHE_MS,
      cooldownDuration: JWKS_COOLDOWN_MS,
      timeoutDuration: JWKS_TIMEOUT_MS,
    });
  }

  /**
   * Fetches the key set at boot so no user request ever pays for it.
   *
   * `createRemoteJWKSet` is lazy: without this, the *first* authenticated
   * request after every deploy triggers the fetch and waits on it. That
   * is not merely slow — verification fails closed, so a cold fetch that
   * runs long rejects a perfectly good session with a 401
   * indistinguishable from a bad token. It showed up in the e2e suite as
   * exactly one failing test per run, always whichever happened to
   * present a token first, which is about as misleading as a symptom
   * gets.
   *
   * Warming it makes the cost a boot cost, paid once, before traffic.
   *
   * A failure here is logged, not thrown. The key set is re-fetched
   * lazily on first use anyway, so a Supabase blip during startup should
   * not stop the process from booting — and the request path is still
   * fail-closed, so nothing is let through in the meantime.
   */
  async onModuleInit(): Promise<void> {
    try {
      // Any header shaped like a real one will do; the point is the
      // fetch, not the lookup. A `kid` nobody published resolves to "no
      // matching key" *after* the key set has been retrieved and cached,
      // which is exactly the state we want to be in.
      await this.jwks({ alg: 'ES256' }, { payload: '', signature: '' });
      this.logger.log(`Supabase signing keys loaded from ${this.jwksUrl}`);
    } catch (error) {
      if (error instanceof errors.JWKSNoMatchingKey) {
        this.logger.log(`Supabase signing keys loaded from ${this.jwksUrl}`);
        return;
      }

      this.logger.warn(
        `Could not preload Supabase signing keys (${error instanceof Error ? error.message : String(error)}). ` +
          'They will be fetched on the first authenticated request; expect that one to be slow.',
      );
    }
  }

  async verify(token: string): Promise<VerifiedStaffToken> {
    if (!token) {
      throw new InvalidStaffTokenError('No token presented');
    }

    return this.isImpersonationToken(token)
      ? this.verifyImpersonation(token)
      : this.verifySupabase(token);
  }

  /**
   * Reads `iss` without verifying anything. A token too malformed to
   * decode is not an impersonation token; it falls through to the
   * Supabase branch and is rejected there, so there is one rejection
   * path rather than two.
   */
  private isImpersonationToken(token: string): boolean {
    try {
      return decodeJwt(token).iss === IMPERSONATION_ISSUER;
    } catch {
      return false;
    }
  }

  private async verifyImpersonation(
    token: string,
  ): Promise<VerifiedStaffToken> {
    try {
      const claims = await this.impersonation.verify(token);

      return {
        sub: claims.sub,
        act: claims.act,
        issuedAtSeconds: claims.iat,
        // An impersonation token says nothing about a mailbox, and
        // shouldn't: the borrowed account's own row is what the
        // verification gate reads.
        emailConfirmedAt: null,
      };
    } catch (error) {
      throw new InvalidStaffTokenError(
        error instanceof Error ? error.message : 'Invalid impersonation token',
      );
    }
  }

  private async verifySupabase(token: string): Promise<VerifiedStaffToken> {
    try {
      const { payload } = await jwtVerify(token, this.jwks, {
        issuer: this.issuer,
        audience: this.audience,
      });

      if (typeof payload.sub !== 'string') {
        throw new Error('Token has no subject');
      }

      return {
        sub: payload.sub,
        // `act` is ours alone. A Supabase token must never be able to
        // claim it — that would let anyone who can sign in describe
        // their own session as somebody else's borrowed one, which is
        // the single claim the audit trail depends on.
        act: null,
        issuedAtSeconds: payload.iat,
        emailConfirmedAt: readEmailConfirmedAt(payload.email_confirmed_at),
      };
    } catch (error) {
      const reason =
        error instanceof Error ? error.message : 'Invalid staff token';

      // Logged at debug, not warn: an expired token is the single most
      // common thing that reaches here (every session crosses its expiry
      // eventually) and is entirely routine. Genuine attacks are visible
      // in the throttle counters and the tenant-access warnings, not
      // here.
      this.logger.debug(`Staff token rejected: ${reason}`);

      throw new InvalidStaffTokenError(reason);
    }
  }
}

/** Supabase sends this as an ISO string, or omits it entirely. */
function readEmailConfirmedAt(value: unknown): Date | null {
  if (typeof value !== 'string') {
    return null;
  }

  const parsed = new Date(value);

  return Number.isNaN(parsed.getTime()) ? null : parsed;
}
