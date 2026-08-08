import { ConfigService } from '@nestjs/config';
import * as jwt from 'jsonwebtoken';
import { Socket } from 'socket.io';
import { AppConfig } from '../config/configuration';
import { CustomerSessionService } from '../customer-session/customer-session.service';
import { PrismaService } from '../database';
import { RealtimeGateway, kitchenRoom, orderRoom } from './realtime.gateway';

const JWT_SECRET = 'test-staff-secret-at-least-32-characters';

function buildConfigService(): ConfigService<AppConfig, true> {
  return {
    get: jest.fn().mockReturnValue(JWT_SECRET),
  } as unknown as ConfigService<AppConfig, true>;
}

function buildSocket(cookieHeader?: string): {
  socket: Socket;
  emit: jest.Mock;
  join: jest.Mock;
} {
  const emit = jest.fn();
  const join = jest.fn();
  const socket = {
    emit,
    join,
    handshake: { headers: { cookie: cookieHeader } },
  } as unknown as Socket;

  return { socket, emit, join };
}

describe('RealtimeGateway', () => {
  describe('kitchen:subscribe', () => {
    it('joins the kitchen room for a valid staff token matching the requested restaurant', () => {
      const gateway = new RealtimeGateway(
        buildConfigService(),
        {} as CustomerSessionService,
        {} as PrismaService,
      );
      const token = jwt.sign(
        { sub: 'user-1', restaurantId: 'restaurant-1', role: 'MANAGER' },
        JWT_SECRET,
      );
      const { socket, emit, join } = buildSocket();

      gateway.handleKitchenSubscribe(socket, {
        restaurantId: 'restaurant-1',
        token,
      });

      expect(join).toHaveBeenCalledWith(kitchenRoom('restaurant-1'));
      expect(emit).toHaveBeenCalledWith('kitchen:subscribed', {
        restaurantId: 'restaurant-1',
      });
    });

    it('rejects an invalid/malformed token', () => {
      const gateway = new RealtimeGateway(
        buildConfigService(),
        {} as CustomerSessionService,
        {} as PrismaService,
      );
      const { socket, emit, join } = buildSocket();

      gateway.handleKitchenSubscribe(socket, {
        restaurantId: 'restaurant-1',
        token: 'not-a-real-jwt',
      });

      expect(join).not.toHaveBeenCalled();
      const [[event, payload]] = emit.mock.calls as [
        [string, { message: string }],
      ];
      expect(event).toBe('error');
      expect(typeof payload.message).toBe('string');
    });

    it('rejects a valid token for a different restaurant, identically to an invalid one', () => {
      const gateway = new RealtimeGateway(
        buildConfigService(),
        {} as CustomerSessionService,
        {} as PrismaService,
      );
      const token = jwt.sign(
        { sub: 'user-1', restaurantId: 'restaurant-A', role: 'MANAGER' },
        JWT_SECRET,
      );
      const { socket, emit, join } = buildSocket();

      gateway.handleKitchenSubscribe(socket, {
        restaurantId: 'restaurant-B',
        token,
      });

      expect(join).not.toHaveBeenCalled();
      expect(emit).toHaveBeenCalledWith('error', expect.any(Object));
    });
  });

  describe('order:subscribe', () => {
    function buildGateway(
      verifyImpl: () => {
        sessionId: string;
        restaurantId: string;
        tableId: string;
      },
      orderFound: boolean,
    ) {
      const customerSession = {
        cookieName: 'customer_session',
        verify: jest.fn().mockImplementation(verifyImpl),
      } as unknown as CustomerSessionService;
      const prisma = {
        order: {
          findFirst: jest
            .fn()
            .mockResolvedValue(orderFound ? { id: 'order-1' } : null),
        },
      } as unknown as PrismaService;

      return new RealtimeGateway(buildConfigService(), customerSession, prisma);
    }

    it('rejects when there is no session cookie at all', async () => {
      const gateway = buildGateway(() => {
        throw new Error('should not be called');
      }, false);
      const { socket, emit, join } = buildSocket(undefined);

      await gateway.handleOrderSubscribe(socket, { orderId: 'order-1' });

      expect(join).not.toHaveBeenCalled();
      expect(emit).toHaveBeenCalledWith('error', expect.any(Object));
    });

    it('rejects an invalid/expired session token', async () => {
      const gateway = buildGateway(() => {
        throw new Error('jwt expired');
      }, false);
      const { socket, emit, join } = buildSocket('customer_session=bad-token');

      await gateway.handleOrderSubscribe(socket, { orderId: 'order-1' });

      expect(join).not.toHaveBeenCalled();
      expect(emit).toHaveBeenCalledWith('error', expect.any(Object));
    });

    it("rejects subscribing to an order that isn't this session's own", async () => {
      const gateway = buildGateway(
        () => ({
          sessionId: 'session-1',
          restaurantId: 'restaurant-1',
          tableId: 'table-1',
        }),
        false,
      );
      const { socket, emit, join } = buildSocket('customer_session=good-token');

      await gateway.handleOrderSubscribe(socket, {
        orderId: 'someone-elses-order',
      });

      expect(join).not.toHaveBeenCalled();
      expect(emit).toHaveBeenCalledWith('error', expect.any(Object));
    });

    it('joins the order room when the order belongs to this session', async () => {
      const gateway = buildGateway(
        () => ({
          sessionId: 'session-1',
          restaurantId: 'restaurant-1',
          tableId: 'table-1',
        }),
        true,
      );
      const { socket, emit, join } = buildSocket('customer_session=good-token');

      await gateway.handleOrderSubscribe(socket, { orderId: 'order-1' });

      expect(join).toHaveBeenCalledWith(orderRoom('order-1'));
      expect(emit).toHaveBeenCalledWith('order:subscribed', {
        orderId: 'order-1',
      });
    });
  });

  describe('emitting', () => {
    it('emits order:created only to the kitchen room', () => {
      const gateway = new RealtimeGateway(
        buildConfigService(),
        {} as CustomerSessionService,
        {} as PrismaService,
      );
      const roomEmit = jest.fn();
      const to = jest.fn().mockReturnValue({ emit: roomEmit });
      gateway.server = { to } as never;

      gateway.emitOrderCreated({ id: 'order-1', restaurantId: 'restaurant-1' });

      expect(to).toHaveBeenCalledWith(kitchenRoom('restaurant-1'));
      expect(roomEmit).toHaveBeenCalledWith(
        'order:created',
        expect.objectContaining({ id: 'order-1' }),
      );
    });

    it('emits order:updated to both the kitchen room and the order room', () => {
      const gateway = new RealtimeGateway(
        buildConfigService(),
        {} as CustomerSessionService,
        {} as PrismaService,
      );
      const roomEmit = jest.fn();
      const to = jest.fn().mockReturnValue({ emit: roomEmit });
      gateway.server = { to } as never;

      gateway.emitOrderUpdated({ id: 'order-1', restaurantId: 'restaurant-1' });

      expect(to).toHaveBeenCalledWith(kitchenRoom('restaurant-1'));
      expect(to).toHaveBeenCalledWith(orderRoom('order-1'));
    });
  });
});
