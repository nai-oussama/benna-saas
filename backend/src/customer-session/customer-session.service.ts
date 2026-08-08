import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CookieOptions } from 'express';
import * as jwt from 'jsonwebtoken';
import { AppConfig } from '../config/configuration';

export const CUSTOMER_SESSION_COOKIE_NAME = 'customer_session';

export interface CustomerSessionPayload {
  sessionId: string;
  restaurantId: string;
  tableId: string;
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
    return jwt.sign(payload, this.secret, { expiresIn: this.ttlSeconds });
  }

  verify(token: string): CustomerSessionPayload {
    return jwt.verify(token, this.secret) as CustomerSessionPayload;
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
