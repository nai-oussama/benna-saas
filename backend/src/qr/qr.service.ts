import { randomUUID } from 'node:crypto';
import { Injectable, NotFoundException } from '@nestjs/common';
import {
  CustomerSessionPayload,
  CustomerSessionService,
} from '../customer-session/customer-session.service';
import { PrismaService } from '../database';
import { SubscriptionsService } from '../subscriptions/subscriptions.service';

export interface QrScanResult {
  token: string;
  restaurant: {
    id: string;
    name: string;
    logoUrl: string | null;
    themeColor: string | null;
    currency: string;
  };
  table: {
    id: string;
    tableNumber: string;
  };
}

@Injectable()
export class QrService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly customerSession: CustomerSessionService,
    private readonly subscriptions: SubscriptionsService,
  ) {}

  async scan(qrToken: string): Promise<QrScanResult> {
    const table = await this.prisma.table.findUnique({
      where: { qrToken },
      include: { restaurant: true },
    });

    // Covers both "never existed" and "regenerated away" — a lookup by
    // exact token match can't distinguish the two, which is the point:
    // an old, rotated-out token must fail exactly like a bogus one (see
    // "QR Token Security"), not leak that it used to be valid.
    if (!table) {
      throw new NotFoundException(
        'This QR code is no longer valid. Please ask staff for a new one.',
      );
    }

    // The front door of the paid product: a scan is what turns a printed
    // QR code into a working menu. A restaurant whose subscription has
    // lapsed stops serving here rather than three screens later at
    // checkout, which is both kinder to the diner and the honest place
    // to put the boundary. Nothing about the restaurant is deleted — the
    // same code works the moment a payment is approved.
    await this.subscriptions.assertServable(table.restaurantId);

    const payload: CustomerSessionPayload = {
      sessionId: randomUUID(),
      restaurantId: table.restaurantId,
      tableId: table.id,
      // Pins the session to the code that opened it, so rotating the
      // code ends the session (see CustomerSessionPayload.qrToken).
      qrToken: table.qrToken,
    };

    return {
      token: this.customerSession.sign(payload),
      restaurant: {
        id: table.restaurant.id,
        name: table.restaurant.name,
        logoUrl: table.restaurant.logoUrl,
        themeColor: table.restaurant.themeColor,
        currency: table.restaurant.currency,
      },
      table: {
        id: table.id,
        tableNumber: table.tableNumber,
      },
    };
  }
}
