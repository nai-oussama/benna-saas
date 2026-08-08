import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Request } from 'express';
import { CustomerSessionService } from '../../customer-session/customer-session.service';

const SESSION_EXPIRED_MESSAGE =
  'No active session — please scan the table QR code again.';

/**
 * The customer-facing counterpart to JwtAuthGuard: applied locally (not
 * globally) to controllers a customer's session cookie should protect —
 * the Menu view and Cart. Those controllers are also marked @Public() so
 * the global staff JwtAuthGuard doesn't reject them for lacking a staff
 * Bearer token; this guard enforces the *separate* customer-session
 * requirement instead.
 */
@Injectable()
export class CustomerSessionGuard implements CanActivate {
  constructor(private readonly customerSession: CustomerSessionService) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context
      .switchToHttp()
      .getRequest<Request & { customerSession?: unknown }>();

    const cookies = request.cookies as Record<string, string> | undefined;
    const token = cookies?.[this.customerSession.cookieName];

    if (!token) {
      throw new UnauthorizedException(SESSION_EXPIRED_MESSAGE);
    }

    try {
      request.customerSession = this.customerSession.verify(token);
    } catch {
      // Same generic message whether the token is missing, malformed,
      // tampered with, or simply expired — nothing here should help an
      // attacker distinguish which.
      throw new UnauthorizedException(SESSION_EXPIRED_MESSAGE);
    }

    return true;
  }
}
