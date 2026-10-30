import { Injectable, UnauthorizedException } from '@nestjs/common';
import { AuthenticatedUser, toSafeUser } from '../../users/safe-user';
import { UsersService } from '../../users/users.service';
import { isIssuedBeforeCutoff } from '../session-cutoff';
import {
  InvalidStaffTokenError,
  StaffTokenVerifier,
} from '../supabase/staff-token-verifier.service';

/**
 * Turns a bearer token into the staff user behind it, or refuses.
 *
 * This is what `JwtStrategy.validate` was, minus Passport. Passport
 * earned its place when the token was an HS256 JWT with a static secret
 * and `passport-jwt` did the extraction and verification for free; it
 * earns nothing once verification is a JWKS lookup that can also be an
 * impersonation token, because every part of that has to be written by
 * hand anyway. Dropping it removes three dependencies
 * (`@nestjs/passport`, `passport`, `passport-jwt`) and one layer of
 * indirection between "a request arrived" and "here is who sent it".
 *
 * Deliberately a plain provider rather than a guard, so the *same* logic
 * can be reused anywhere a token must be checked without drifting from
 * JwtAuthGuard's. Live-update channels no longer need it separately:
 * their tickets are issued over REST, behind JwtAuthGuard itself.
 *
 * The database is re-read on every request, exactly as before. A token's
 * claims record where a user was when it was signed; a deleted,
 * demoted or transferred staff member has to lose access immediately,
 * not whenever their token happens to expire. This is also what makes
 * roles safe to keep out of the token entirely — see StaffTokenVerifier.
 */
@Injectable()
export class SupabaseAuthStrategy {
  constructor(
    private readonly verifier: StaffTokenVerifier,
    private readonly usersService: UsersService,
  ) {}

  /**
   * `authorizationHeader` is the raw header value; the Bearer scheme is
   * parsed here so REST and the WebSocket cannot disagree about what
   * counts as a well-formed one.
   */
  async authenticateHeader(
    authorizationHeader: string | undefined,
  ): Promise<AuthenticatedUser> {
    return this.authenticate(extractBearerToken(authorizationHeader));
  }

  async authenticate(token: string | null): Promise<AuthenticatedUser> {
    if (!token) {
      throw new UnauthorizedException('No credentials presented');
    }

    const claims = await this.verifyOrThrow(token);
    const user = await this.usersService.findById(claims.sub);

    // The orphan case, among others: a Supabase identity with no row
    // here is a credential that opens nothing. Deliberately the same
    // refusal as a bad signature — whether an id exists in our database
    // is not something a caller gets to probe.
    if (!user) {
      throw new UnauthorizedException('User no longer exists');
    }

    if (isIssuedBeforeCutoff(claims.issuedAtSeconds, user.passwordChangedAt)) {
      throw new UnauthorizedException(
        'Your password was changed. Please sign in again.',
      );
    }

    // Checked after the password cutoff so the message stays specific:
    // both refuse the token, but "your password was changed" tells a
    // user something different from "you signed out", and whichever
    // happened more recently is the one worth naming.
    if (isIssuedBeforeCutoff(claims.issuedAtSeconds, user.sessionsRevokedAt)) {
      throw new UnauthorizedException('You are signed out. Please sign in.');
    }

    return { ...toSafeUser(user), impersonatedBy: claims.act };
  }

  /**
   * Collapses every verification failure into one 401.
   *
   * A malformed token, an expired one, a forged signature and an
   * unreachable JWKS endpoint are all the same answer to the caller.
   * The last of those is the one worth being explicit about: an
   * identity provider we cannot reach is a reason to stop, never a
   * reason to let the request through.
   */
  private async verifyOrThrow(token: string) {
    try {
      return await this.verifier.verify(token);
    } catch (error) {
      if (error instanceof InvalidStaffTokenError) {
        throw new UnauthorizedException('Invalid or expired session');
      }

      throw error;
    }
  }
}

/**
 * Pulls the token out of an `Authorization: Bearer <token>` header.
 *
 * Case-insensitive on the scheme, because that is what RFC 7235 says,
 * and returns null rather than throwing on anything else — the caller
 * owns the refusal so there is one place it happens.
 */
export function extractBearerToken(
  authorizationHeader: string | undefined,
): string | null {
  if (!authorizationHeader) {
    return null;
  }

  const [scheme, token] = authorizationHeader.split(' ');

  if (!token || scheme?.toLowerCase() !== 'bearer') {
    return null;
  }

  return token.trim() || null;
}
