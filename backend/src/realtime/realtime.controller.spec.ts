import { NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { StaffRole } from '@prisma/client';
import { AppConfig } from '../config/configuration';
import type { CustomerSessionPayload } from '../customer-session/customer-session.service';
import { PrismaService } from '../database';
import type { SafeUser } from '../users/safe-user';
import {
  CustomerRealtimeController,
  StaffRealtimeController,
} from './realtime.controller';
import { epochAt, topicFor } from './realtime-topics';

const SECRET = 'a-realtime-channel-secret-of-at-least-32-chars';
const config = {
  get: () => SECRET,
} as unknown as ConfigService<AppConfig, true>;

function staff(restaurantId: string | null, role = StaffRole.KITCHEN_STAFF) {
  return { id: 'user-1', role, restaurantId } as unknown as SafeUser;
}

const session = {
  sessionId: 'session-1',
  restaurantId: 'restaurant-1',
  tableId: 'table-1',
} as CustomerSessionPayload;

describe('StaffRealtimeController', () => {
  const controller = new StaffRealtimeController(config);

  it('issues the restaurant feed to its own staff', () => {
    const ticket = controller.issue('restaurant-1', staff('restaurant-1'));

    expect(ticket.topic).toBe(
      topicFor(SECRET, 'kitchen', 'restaurant-1', epochAt(Date.now())),
    );
  });

  it("refuses another restaurant's feed, as a not-found", () => {
    expect(() =>
      controller.issue('restaurant-2', staff('restaurant-1')),
    ).toThrow(NotFoundException);
  });
});

describe('CustomerRealtimeController', () => {
  function build(found: boolean) {
    const findFirst = jest.fn().mockResolvedValue(found ? { id: 'x-1' } : null);
    const prisma = {
      order: { findFirst },
      serverCall: { findFirst },
    } as unknown as PrismaService;

    return {
      controller: new CustomerRealtimeController(config, prisma),
      findFirst,
    };
  }

  it("issues an order's feed only to the session that placed it", async () => {
    const { controller, findFirst } = build(true);

    const ticket = await controller.issueForOrder('x-1', session);

    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'x-1', customerSessionId: 'session-1' },
      }),
    );
    expect(ticket.topic.startsWith('order:x-1:')).toBe(true);
  });

  it("refuses someone else's order or call", async () => {
    const { controller } = build(false);

    await expect(controller.issueForOrder('x-1', session)).rejects.toThrow(
      NotFoundException,
    );
    await expect(controller.issueForServerCall('x-1', session)).rejects.toThrow(
      NotFoundException,
    );
  });
});
