import { Controller, Param, ParseUUIDPipe, Post, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { Public } from '../common/decorators/public.decorator';
import { CustomerSessionService } from '../customer-session/customer-session.service';
import type { QrScanResult } from './qr.service';
import { QrService } from './qr.service';

// Tighter than the global default — qrToken is a UUID, but this
// endpoint is unauthenticated and public, so it's the natural target
// for a token-enumeration attempt. A real diner scans one QR code, not
// dozens per minute.
const QR_SCAN_THROTTLE_TTL_MS = 60_000;
const QR_SCAN_THROTTLE_LIMIT = 20;

/**
 * The QR code physically on a table encodes a frontend URL containing
 * this token (e.g. https://app.example.com/t/:qrToken) — the frontend
 * page calls this endpoint, gets the session cookie set, then routes the
 * customer straight to the menu. No restaurant-selection screen; the
 * token alone determines both Restaurant and Table (see "QR Flow").
 */
@Controller('qr')
export class QrController {
  constructor(
    private readonly qrService: QrService,
    private readonly customerSession: CustomerSessionService,
  ) {}

  @Public()
  @Throttle({
    default: { ttl: QR_SCAN_THROTTLE_TTL_MS, limit: QR_SCAN_THROTTLE_LIMIT },
  })
  @Post(':qrToken/scan')
  async scan(
    @Param('qrToken', ParseUUIDPipe) qrToken: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Omit<QrScanResult, 'token'>> {
    const { token, restaurant, table } = await this.qrService.scan(qrToken);

    res.cookie(
      this.customerSession.cookieName,
      token,
      this.customerSession.cookieOptions,
    );

    // The token lives only in the HttpOnly cookie the browser just
    // received — never in the JSON body, or it'd be readable from JS.
    return { restaurant, table };
  }
}
