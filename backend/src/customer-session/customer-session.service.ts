import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CookieOptions } from 'express';
import * as jwt from 'jsonwebtoken';
import { AppConfig } from '../config/configuration';

export const CUSTOMER_SESSION_COOKIE_NAME = 'customer_session';

/** The only algorithm this service signs or accepts. See verify(). */
const SIGNING_ALGORITHM = 'HS256' as const;

export interface CustomerSessionPayload {
  sessionId: string;
  restaurantId: string;
  tableId: string;
  /**
   * The table's QR token *as it was when this session was opened*.
   *
   * Carried so that regenerating a table's code actually ends the
   * sessions it produced. Without it the session named only a tableId,
   * which does not change when the token rotates — so the one remedy
   * staff have for a leaked or photographed QR code ("regenerate")
   * stopped new scans while leaving every session already opened with
   * the old code ordering to that table for the rest of its lifetime.
   * See TablesService.regenerateQrToken and OrdersService.createFromCart.
   */
  qrToken: string;
}

/**
 * Every field a caller will hand to a database filter must actually be
 * present and a non-empty string — see verify() for what an absent one
 * would do.
 */
function isCustomerSessionPayload(
  value: unknown,
): value is CustomerSessionPayload {
  if (typeof value !== 'object' || value === null) {
    return false;
  }

  const candidate = value as Record<string, unknown>;

  return (['sessionId', 'restaurantId', 'tableId', 'qrToken'] as const).every(
    (field) =>
      typeof candidate[field] === 'string' && candidate[field].length > 0,
  );
}

/**
 * Signs/verifies the customer session token described in
 * PROJECT_REQUIREMENTS.md's "Customer Session Model": a signed, HttpOnly
 * cookie scoped to a restaurantId + tableId, issued on QR scan. This is
 * a JWT (self-contained, no DB session table), but deliberately signed
 * with its own secret (CUSTOMER_SESSION_SECRET) rather than reusing the
 * staff JWT_SECRET — customers and staff are different trust boundaries.
 *
 * `sessionId` is a fresh UUID per scan, not derived from restaurantId +
 * tableId — it's the identifier future phases key the cart and orders to
 * ("order-status lookups are scoped to the session that created the
 * order"), so two customers at the same table get independent sessions.
 */
@Injectable()
export class CustomerSessionService {
  private readonly secret: string;
  private readonly ttlSeconds: number;
  private readonly isProduction: boolean;

  constructor(configService: ConfigService<AppConfig, true>) {
    this.secret = configService.get('customerSession.secret', {
      infer: true,
    });
    this.ttlSeconds = configService.get('customerSession.ttlSeconds', {
      infer: true,
    });
    this.isProduction =
      configService.get('env', { infer: true }) === 'production';
  }

  sign(payload: CustomerSessionPayload): string {
    return jwt.sign(payload, this.secret, {
      algorithm: SIGNING_ALGORITHM,
      expiresIn: this.ttlSeconds,
    });
  }

  /**
   * Verifies signature *and* shape.
   *
   * The algorithm is pinned rather than left to jsonwebtoken's defaults.
   * Those defaults are safe today — a string key restricts verification
   * to HMAC, so neither `alg: none` nor an RS256/HS256 confusion is
   * accepted — but that safety is a property of the library version, and
   * naming the one algorithm we ever sign with costs nothing.
   *
   * The shape check replaces a bare `as CustomerSessionPayload`, which
   * asserted rather than verified. Every field here is used as a
   * database filter downstream, and Prisma treats `undefined` as *no
   * filter*: a token that verified but carried no `sessionId` would turn
   * `findMany({ where: { customerSessionId: session.sessionId } })` —
   * "my cart", "my orders" — into a query returning every row in the
   * table. Nothing signs such a token today (QrService is the only
   * issuer), so this closes a latent hazard rather than a live hole; it
   * is the difference between "no current caller does that" and "no
   * caller can".
   */
  verify(token: string): CustomerSessionPayload {
    const decoded = jwt.verify(token, this.secret, {
      algorithms: [SIGNING_ALGORITHM],
    });

    if (!isCustomerSessionPayload(decoded)) {
      throw new jwt.JsonWebTokenError('Malformed customer session payload');
    }

    return decoded;
  }

  get cookieName(): string {
    return CUSTOMER_SESSION_COOKIE_NAME;
  }

  // SameSite=None is required for the common production topology —
  // frontend and backend on different domains (see "Suggested Tech
  // Stack": Vercel + Railway) — and browsers only honor None alongside
  // Secure. Locally over plain HTTP, a Secure cookie would silently never
  // get set, so dev relaxes to Lax instead.
  get cookieOptions(): CookieOptions {
    return {
      httpOnly: true,
      secure: this.isProduction,
      sameSite: this.isProduction ? 'none' : 'lax',
      maxAge: this.ttlSeconds * 1000,
      path: '/',
    };
  }
}
