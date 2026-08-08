import { randomUUID } from 'node:crypto';
import { Injectable, NotFoundException } from '@nestjs/common';
import {
  CustomerSessionPayload,
  CustomerSessionService,
} from '../customer-session/customer-session.service';
import { PrismaService } from '../database';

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

    const payload: CustomerSessionPayload = {
      sessionId: randomUUID(),
      restaurantId: table.restaurantId,
      tableId: table.id,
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
