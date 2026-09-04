import { Socket } from 'socket.io';
import {
  StaffTokenVerifier,
  VerifiedStaffToken,
} from '../auth/supabase/staff-token-verifier.service';
import { CustomerSessionService } from '../customer-session/customer-session.service';
import { PrismaService } from '../database';
import { RealtimeGateway, kitchenRoom, orderRoom } from './realtime.gateway';

/**
 * The gateway no longer verifies anything itself.
 *
 * It used to hold an inline `jwt.verify` with its own copy of the secret
 * and the algorithm — the arrangement that lets two code paths quietly
 * disagree about what a valid token is — and these tests correspondingly
 * signed their own. Verification is now delegated to the same
 * StaffTokenVerifier the REST path uses, so the token here is an opaque
 * string and the interesting variable is what the verifier *returns*.
 *
 * That is not a loss of coverage: whether a signature, an expiry or an
 * impersonation issuer is acceptable is the verifier's question, and it
 * is answered in its own spec. What remains the gateway's question — and
 * what is tested below — is everything it does with the claims
 * afterwards.
 */
const STAFF_TOKEN = 'an-opaque-staff-token';

function staffClaims(
  overrides: Partial<VerifiedStaffToken> = {},
): VerifiedStaffToken {
  return {
    sub: 'user-1',
    act: null,
    issuedAtSeconds: Math.floor(Date.now() / 1000),
    ...overrides,
  };
}

/** A verifier that always accepts (with `result`), or always rejects. */
function stubStaffTokens(
  result: VerifiedStaffToken | Error,
): StaffTokenVerifier {
  return {
    verify: jest.fn(() =>
      result instanceof Error
        ? Promise.reject(result)
        : Promise.resolve(result),
    ),
  } as unknown as StaffTokenVerifier;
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
    /**
     * `staffRow` is what the DB says about the account behind the token —
     * null for one that has been deleted. The gateway re-reads it on
     * every subscribe, so the fixture has to supply it even for the
     * cases that never get that far.
     */
    function buildGateway(
      staffRow: {
        restaurantId: string | null;
        passwordChangedAt: Date | null;
        sessionsRevokedAt?: Date | null;
      } | null = { restaurantId: 'restaurant-1', passwordChangedAt: null },
      staffTokens: StaffTokenVerifier = stubStaffTokens(staffClaims()),
    ) {
      const prisma = {
        user: {
          findUnique: jest
            .fn()
            // `sessionsRevokedAt` defaulted in so each case only has to
            // state the cutoff it is actually about.
            .mockResolvedValue(
              staffRow && { sessionsRevokedAt: null, ...staffRow },
            ),
        },
      } as unknown as PrismaService;

      return new RealtimeGateway(
        staffTokens,
        {} as CustomerSessionService,
        prisma,
      );
    }

    it('joins the kitchen room for a valid staff token matching the requested restaurant', async () => {
      const gateway = buildGateway();
      const { socket, emit, join } = buildSocket();

      await gateway.handleKitchenSubscribe(socket, {
        restaurantId: 'restaurant-1',
        token: STAFF_TOKEN,
      });

      expect(join).toHaveBeenCalledWith(kitchenRoom('restaurant-1'));
      expect(emit).toHaveBeenCalledWith('kitchen:subscribed', {
        restaurantId: 'restaurant-1',
      });
    });

    it('rejects an invalid/malformed token', async () => {
      // The verifier is what refuses it; the gateway's job is to turn
      // that rejection into an error event rather than an exception.
      const gateway = buildGateway(
        undefined,
        stubStaffTokens(new Error('Invalid staff token')),
      );
      const { socket, emit, join } = buildSocket();

      await gateway.handleKitchenSubscribe(socket, {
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

    it('rejects a valid token for a different restaurant, identically to an invalid one', async () => {
      const gateway = buildGateway();
      const { socket, emit, join } = buildSocket();

      await gateway.handleKitchenSubscribe(socket, {
        restaurantId: 'restaurant-B',
        token: STAFF_TOKEN,
      });

      expect(join).not.toHaveBeenCalled();
      expect(emit).toHaveBeenCalledWith('error', expect.any(Object));
    });

    // The four ways a still-unexpired token stops being good, each of
    // which the REST path already refuses in SupabaseAuthStrategy.
    it('rejects a token whose staff account no longer exists', async () => {
      const gateway = buildGateway(null);
      const { socket, emit, join } = buildSocket();

      await gateway.handleKitchenSubscribe(socket, {
        restaurantId: 'restaurant-1',
        token: STAFF_TOKEN,
      });

      expect(join).not.toHaveBeenCalled();
      expect(emit).toHaveBeenCalledWith('error', expect.any(Object));
    });

    it('rejects a token issued before the account password was changed', async () => {
      const gateway = buildGateway({
        restaurantId: 'restaurant-1',
        // An hour after the token below was issued.
        passwordChangedAt: new Date(Date.now() + 3_600_000),
      });
      const { socket, emit, join } = buildSocket();

      await gateway.handleKitchenSubscribe(socket, {
        restaurantId: 'restaurant-1',
        token: STAFF_TOKEN,
      });

      expect(join).not.toHaveBeenCalled();
      expect(emit).toHaveBeenCalledWith('error', expect.any(Object));
    });

    /**
     * The half of revocation that only exists after the migration.
     * Supabase can kill a refresh token but cannot revoke an access
     * token it has already issued — that stays valid until its own
     * `exp`. Without this check, signing out closed every REST door
     * while leaving the socket streaming live orders to whoever still
     * held the old token, for the rest of its lifetime.
     */
    it('rejects a token issued before the account signed out', async () => {
      const gateway = buildGateway({
        restaurantId: 'restaurant-1',
        passwordChangedAt: null,
        sessionsRevokedAt: new Date(Date.now() + 3_600_000),
      });
      const { socket, emit, join } = buildSocket();

      await gateway.handleKitchenSubscribe(socket, {
        restaurantId: 'restaurant-1',
        token: STAFF_TOKEN,
      });

      expect(join).not.toHaveBeenCalled();
      expect(emit).toHaveBeenCalledWith('error', expect.any(Object));
    });

    it('rejects a token whose account has since moved to another restaurant', async () => {
      const gateway = buildGateway({
        restaurantId: 'restaurant-2',
        passwordChangedAt: null,
      });
      const { socket, emit, join } = buildSocket();

      await gateway.handleKitchenSubscribe(socket, {
        restaurantId: 'restaurant-1',
        token: STAFF_TOKEN,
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

      return new RealtimeGateway(
        stubStaffTokens(staffClaims()),
        customerSession,
        prisma,
      );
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
          qrToken: 'qr-token-1',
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
          qrToken: 'qr-token-1',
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
        stubStaffTokens(staffClaims()),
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
        stubStaffTokens(staffClaims()),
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
