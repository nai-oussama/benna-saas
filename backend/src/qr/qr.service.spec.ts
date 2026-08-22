import { NotFoundException } from '@nestjs/common';
import { CustomerSessionService } from '../customer-session/customer-session.service';
import { PrismaService } from '../database';
import { SubscriptionsService } from '../subscriptions/subscriptions.service';
import { QrService } from './qr.service';

function buildTableWithRestaurant() {
  return {
    id: 'table-1',
    restaurantId: 'restaurant-1',
    tableNumber: '5',
    qrToken: 'qr-token-1',
    status: 'FREE' as const,
    createdAt: new Date('2026-01-01'),
    updatedAt: new Date('2026-01-01'),
    restaurant: {
      id: 'restaurant-1',
      name: 'Test Restaurant',
      logoUrl: null,
      themeColor: '#112233',
      currency: 'USD',
    },
  };
}

function buildService(
  table: ReturnType<typeof buildTableWithRestaurant> | null,
) {
  const prisma = { table: { findUnique: jest.fn().mockResolvedValue(table) } };
  const customerSession = { sign: jest.fn().mockReturnValue('signed-token') };
  // Entitled by default: these tests are about resolving a QR token, not
  // about billing. The "expired restaurant refuses the scan" case is
  // covered end-to-end in test/subscriptions-access.e2e-spec.ts, where a
  // real subscription row makes the assertion meaningful.
  const subscriptions = {
    assertServable: jest.fn().mockResolvedValue(undefined),
  };

  return {
    service: new QrService(
      prisma as unknown as PrismaService,
      customerSession as unknown as CustomerSessionService,
      subscriptions as unknown as SubscriptionsService,
    ),
    prisma,
    customerSession,
    subscriptions,
  };
}

describe('QrService', () => {
  it('resolves a valid QR token to a signed session + restaurant/table summary', async () => {
    const table = buildTableWithRestaurant();
    const { service, prisma } = buildService(table);

    const result = await service.scan('qr-token-1');

    expect(prisma.table.findUnique).toHaveBeenCalledWith({
      where: { qrToken: 'qr-token-1' },
      include: { restaurant: true },
    });
    expect(result.token).toBe('signed-token');
    expect(result.restaurant).toEqual({
      id: 'restaurant-1',
      name: 'Test Restaurant',
      logoUrl: null,
      themeColor: '#112233',
      currency: 'USD',
    });
    expect(result.table).toEqual({ id: 'table-1', tableNumber: '5' });
  });

  it('signs a session payload scoped to the resolved restaurant/table', async () => {
    const table = buildTableWithRestaurant();
    const { service, customerSession } = buildService(table);

    await service.scan('qr-token-1');

    expect(customerSession.sign).toHaveBeenCalledWith(
      expect.objectContaining({
        restaurantId: 'restaurant-1',
        tableId: 'table-1',
      }),
    );
    const [[signedPayload]] = customerSession.sign.mock.calls as [
      [{ sessionId: string }],
    ];
    expect(typeof signedPayload.sessionId).toBe('string');
    expect(signedPayload.sessionId.length).toBeGreaterThan(0);
  });

  it('issues a different sessionId on each scan, even for the same table', async () => {
    const table = buildTableWithRestaurant();
    const { service, customerSession } = buildService(table);

    await service.scan('qr-token-1');
    await service.scan('qr-token-1');

    const [[first], [second]] = customerSession.sign.mock.calls as [
      [{ sessionId: string }],
      [{ sessionId: string }],
    ];
    expect(first.sessionId).not.toBe(second.sessionId);
  });

  it('throws a friendly NotFoundException for a bogus or regenerated-away token', async () => {
    const { service, customerSession } = buildService(null);

    await expect(service.scan('nonexistent-token')).rejects.toThrow(
      NotFoundException,
    );
    expect(customerSession.sign).not.toHaveBeenCalled();
  });
});
