import { BadRequestException, Injectable } from '@nestjs/common';
import { AuthTokenType } from '@prisma/client';
import { createHash, randomBytes } from 'node:crypto';
import { PrismaService } from '../database';

/** What the caller mails out, and what to tell the recipient about it. */
export interface IssuedToken {
  /** The raw token — this value exists in memory and in the email only.
   * The database holds nothing but its digest, so it can never be
   * recovered afterwards, only reissued. */
  token: string;
  expiresAt: Date;
}

// 32 bytes of CSPRNG output, base64url-encoded to survive a query string
// untouched. Well past guessing range, which is what lets the token be
// the only thing standing between a stranger and the account it opens.
const TOKEN_BYTES = 32;

/**
 * Issues and redeems the single-use links sent by email — "confirm your
 * address" and "set a new password" (see AuthTokenType).
 *
 * The token is only ever stored as a SHA-256 digest. Anyone holding a
 * database dump therefore holds nothing they can present back to the
 * API, exactly as with a password hash; SHA-256 rather than bcrypt
 * because the input is already 256 bits of randomness, so there is no
 * dictionary for stretching to slow down.
 */
@Injectable()
export class AuthTokensService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Mints a token, invalidating any the user still holds of the same
   * type. Asking for a second reset link must retire the first: two live
   * links means the older one keeps working long after the person who
   * requested the newer one assumed it was replaced.
   */
  async issue(
    userId: string,
    type: AuthTokenType,
    ttlMs: number,
  ): Promise<IssuedToken> {
    const token = randomBytes(TOKEN_BYTES).toString('base64url');
    const expiresAt = new Date(Date.now() + ttlMs);

    await this.prisma.$transaction([
      this.prisma.authToken.updateMany({
        where: { userId, type, usedAt: null },
        data: { usedAt: new Date() },
      }),
      this.prisma.authToken.create({
        data: { userId, type, tokenHash: hashToken(token), expiresAt },
      }),
    ]);

    return { token, expiresAt };
  }

  /**
   * Redeems a token and returns whose account it opens.
   *
   * Consumption is a conditional UPDATE on `usedAt`, not a read followed
   * by a write: a link clicked twice in quick succession (a mail client
   * prefetching it, a double tap) must be spent exactly once, and only
   * the database can settle that race.
   *
   * `type` is checked as part of the lookup so a verification link can
   * never be redeemed for a password reset — they are the same shape of
   * secret, and only this check keeps the weaker one (mailed to an
   * unproven address) from being escalated into the stronger.
   */
  async consume(rawToken: string, type: AuthTokenType): Promise<string> {
    const existing = await this.prisma.authToken.findUnique({
      where: { tokenHash: hashToken(rawToken) },
    });

    if (!existing || existing.type !== type) {
      throw new BadRequestException(
        'This link is not valid. Request a new one.',
      );
    }

    // Distinguished from "invalid" deliberately: a link that has already
    // been used is one the person in front of us successfully used a
    // moment ago, and telling them so is more useful than implying they
    // were phished. Nothing is disclosed by it — presenting the token at
    // all means already holding it.
    if (existing.usedAt) {
      throw new BadRequestException(
        'This link has already been used. Request a new one.',
      );
    }

    if (existing.expiresAt.getTime() <= Date.now()) {
      throw new BadRequestException(
        'This link has expired. Request a new one.',
      );
    }

    const claimed = await this.prisma.authToken.updateMany({
      where: { id: existing.id, usedAt: null },
      data: { usedAt: new Date() },
    });

    // Lost the race against a concurrent redemption of the same link —
    // same outcome as the already-used branch above, reached the other
    // way round.
    if (claimed.count !== 1) {
      throw new BadRequestException(
        'This link has already been used. Request a new one.',
      );
    }

    return existing.userId;
  }

  /**
   * Retires every outstanding link of a type without redeeming one —
   * used after a password is changed by any other route, so a reset
   * email already in an inbox can't be used to change it back.
   */
  async invalidateAll(userId: string, type: AuthTokenType): Promise<void> {
    await this.prisma.authToken.updateMany({
      where: { userId, type, usedAt: null },
      data: { usedAt: new Date() },
    });
  }
}

function hashToken(rawToken: string): string {
  return createHash('sha256').update(rawToken).digest('hex');
}
