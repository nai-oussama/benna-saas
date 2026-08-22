import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CurrentCustomerSession } from '../common/decorators/current-customer-session.decorator';
import { Public } from '../common/decorators/public.decorator';
import { CustomerSessionGuard } from '../common/guards/customer-session.guard';
import type { CustomerSessionPayload } from '../customer-session/customer-session.service';
import { ServerCallsService, ServerCallView } from './server-calls.service';

// Matched to the cart's budget rather than set tighter, because the
// throttler keys on IP and every diner in the room is behind the
// restaurant's one WiFi NAT — a limit sized for "how often would one
// person press this" would actually be "how often can the entire dining
// room press this", and would start silently refusing tables at busy
// service.
//
// The limit is a backstop here, not the real defence. The unique index
// on openTableId caps open calls at one per table no matter how many
// presses arrive, so a diner leaning on the button creates no rows and
// wakes nobody twice.
const CALL_THROTTLE_TTL_MS = 60_000;
const CALL_THROTTLE_LIMIT = 60;

/**
 * Customer-facing "call the server" — the button a diner presses when the
 * menu doesn't have what they want, the food isn't right, or they just
 * need a person.
 *
 * Session-scoped like Cart and customer Orders: the restaurant and table
 * come from the verified QR-scan cookie, never from the request, so the
 * only table anyone can buzz is the one they actually scanned into.
 */
@Controller('server-calls')
@Public()
@UseGuards(CustomerSessionGuard)
export class CustomerServerCallsController {
  constructor(private readonly serverCallsService: ServerCallsService) {}

  @Throttle({
    default: { ttl: CALL_THROTTLE_TTL_MS, limit: CALL_THROTTLE_LIMIT },
  })
  @Post()
  // 200, not 201: pressing again when the table already has an open call
  // returns that existing call rather than creating a second one, so
  // "created" would be a lie half the time.
  @HttpCode(HttpStatus.OK)
  raise(
    @CurrentCustomerSession() session: CustomerSessionPayload,
  ): Promise<ServerCallView> {
    return this.serverCallsService.raise(session);
  }

  /** This session's most recent call, so the app can show whether anyone
   * has picked it up yet. Null when they've never pressed the button. */
  @Get('mine')
  findMine(
    @CurrentCustomerSession() session: CustomerSessionPayload,
  ): Promise<ServerCallView | null> {
    return this.serverCallsService.findLatestForSession(session.sessionId);
  }
}
