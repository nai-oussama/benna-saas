import { NotFoundException } from '@nestjs/common';
import { Prisma, ServerCallStatus, StaffRole } from '@prisma/client';
import { PrismaService } from '../database';
import { RealtimePublisher } from '../realtime/realtime.publisher';
import { SafeUser } from '../users/safe-user';
import { ServerCallsService } from './server-calls.service';

const RESTAURANT_ID = 'restaurant-1';
const TABLE_ID = 'table-1';
const SESSION_ID = 'session-1';

const session = {
  sessionId: SESSION_ID,
  restaurantId: RESTAURANT_ID,
  tableId: TABLE_ID,
  qrToken: 'qr-token-1',
};

function buildServer(overrides: Partial<SafeUser> = {}): SafeUser {
  return {
    id: 'server-1',
    restaurantId: RESTAURANT_ID,
    email: 'amina@example.test',
    name: 'Amina',
    role: StaffRole.SERVER,
    emailVerifiedAt: null,
    createdAt: new Date('2026-01-01'),
    updatedAt: new Date('2026-01-01'),
    ...overrides,
  };
}

function buildCall(overrides: Record<string, unknown> = {}) {
  return {
    id: 'call-1',
    restaurantId: RESTAURANT_ID,
    tableId: TABLE_ID,
    customerSessionId: SESSION_ID,
    status: ServerCallStatus.OPEN,
    openTableId: TABLE_ID,
    acknowledgedById: null,
    acknowledgedAt: null,
    createdAt: new Date('2026-01-01T12:00:00Z'),
    updatedAt: new Date('2026-01-01T12:00:00Z'),
    table: { tableNumber: '6' },
    acknowledgedBy: null,
    ...overrides,
  };
}

function uniqueViolation() {
  return new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
    code: 'P2002',
    clientVersion: 'test',
    meta: { target: ['openTableId'] },
  });
}

function buildPrismaMock() {
  return {
    table: { findFirst: jest.fn().mockResolvedValue({ id: TABLE_ID }) },
    serverCall: {
      create: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn(),
      findUnique: jest.fn(),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
  };
}

function buildGatewayMock() {
  return {
    emitServerCallCreated: jest.fn(),
    emitServerCallUpdated: jest.fn(),
  };
}

function buildService(
  prisma: ReturnType<typeof buildPrismaMock>,
  gateway: ReturnType<typeof buildGatewayMock>,
) {
  return new ServerCallsService(
    prisma as unknown as PrismaService,
    gateway as unknown as RealtimePublisher,
  );
}

describe('ServerCallsService', () => {
  describe('raise', () => {
    it('creates an open call from the signed session, never from client input', async () => {
      const prisma = buildPrismaMock();
      prisma.serverCall.create.mockResolvedValue(buildCall());
      const gateway = buildGatewayMock();

      const result = await buildService(prisma, gateway).raise(session);

      const [[createCall]] = prisma.serverCall.create.mock.calls as [
        [{ data: Record<string, unknown> }],
      ];
      expect(createCall.data).toMatchObject({
        restaurantId: RESTAURANT_ID,
        tableId: TABLE_ID,
        customerSessionId: SESSION_ID,
        // Set only while open — it's the column the unique index caps.
        openTableId: TABLE_ID,
      });
      expect(result.tableNumber).toBe('6');
      expect(gateway.emitServerCallCreated).toHaveBeenCalledWith(result);
    });

    it('returns the existing call instead of a duplicate when the table already has one open', async () => {
      const prisma = buildPrismaMock();
      prisma.serverCall.create.mockRejectedValue(uniqueViolation());
      prisma.serverCall.findUnique.mockResolvedValue(buildCall());
      const gateway = buildGatewayMock();

      const result = await buildService(prisma, gateway).raise(session);

      expect(result.id).toBe('call-1');
      // Pressing again must not re-buzz a floor that's already been told.
      expect(gateway.emitServerCallCreated).not.toHaveBeenCalled();
    });

    it('retries once when the colliding call was answered in the gap, then succeeds', async () => {
      const prisma = buildPrismaMock();
      prisma.serverCall.create
        .mockRejectedValueOnce(uniqueViolation())
        .mockResolvedValueOnce(buildCall({ id: 'call-2' }));
      // Answered between our failed insert and this read, so the table is
      // free to call again.
      prisma.serverCall.findUnique.mockResolvedValue(null);
      const gateway = buildGatewayMock();

      const result = await buildService(prisma, gateway).raise(session);

      expect(result.id).toBe('call-2');
      expect(prisma.serverCall.create).toHaveBeenCalledTimes(2);
    });

    it('rejects a session whose table no longer exists rather than surfacing a foreign-key error', async () => {
      const prisma = buildPrismaMock();
      prisma.table.findFirst.mockResolvedValue(null);

      await expect(
        buildService(prisma, buildGatewayMock()).raise(session),
      ).rejects.toThrow(NotFoundException);
      expect(prisma.serverCall.create).not.toHaveBeenCalled();
    });
  });

  describe('acknowledge', () => {
    it('claims an open call, recording who took it, and tells both the floor and the table', async () => {
      const prisma = buildPrismaMock();
      prisma.serverCall.findFirst.mockResolvedValue(
        buildCall({
          status: ServerCallStatus.ACKNOWLEDGED,
          openTableId: null,
          acknowledgedById: 'server-1',
          acknowledgedAt: new Date('2026-01-01T12:01:00Z'),
          acknowledgedBy: { name: 'Amina' },
        }),
      );
      const gateway = buildGatewayMock();

      const result = await buildService(prisma, gateway).acknowledge(
        RESTAURANT_ID,
        'call-1',
        buildServer(),
      );

      const [[updateCall]] = prisma.serverCall.updateMany.mock.calls as [
        [{ where: Record<string, unknown>; data: Record<string, unknown> }],
      ];
      // status: OPEN in the WHERE is what makes this a claim rather than
      // an overwrite — the same guard as marking an order served.
      expect(updateCall.where).toEqual({
        id: 'call-1',
        restaurantId: RESTAURANT_ID,
        status: ServerCallStatus.OPEN,
      });
      // Releasing the slot in the same statement lets the table buzz again.
      expect(updateCall.data).toMatchObject({
        status: ServerCallStatus.ACKNOWLEDGED,
        openTableId: null,
        acknowledgedById: 'server-1',
      });
      expect(result.acknowledgedByName).toBe('Amina');
      expect(gateway.emitServerCallUpdated).toHaveBeenCalledWith(result);
    });

    it('tells a second server who already took the table instead of stealing the call', async () => {
      const prisma = buildPrismaMock();
      prisma.serverCall.updateMany.mockResolvedValue({ count: 0 });
      prisma.serverCall.findFirst.mockResolvedValue(
        buildCall({
          status: ServerCallStatus.ACKNOWLEDGED,
          openTableId: null,
          acknowledgedById: 'server-1',
          acknowledgedBy: { name: 'Amina' },
        }),
      );
      const gateway = buildGatewayMock();

      await expect(
        buildService(prisma, gateway).acknowledge(
          RESTAURANT_ID,
          'call-1',
          buildServer({ id: 'server-2', name: 'Yacine' }),
        ),
      ).rejects.toThrow(/Amina is already taking care of table 6/);
      expect(gateway.emitServerCallUpdated).not.toHaveBeenCalled();
    });

    it('404s a call belonging to another restaurant', async () => {
      const prisma = buildPrismaMock();
      prisma.serverCall.findFirst.mockResolvedValue(null);

      await expect(
        buildService(prisma, buildGatewayMock()).acknowledge(
          'other-restaurant',
          'call-1',
          buildServer(),
        ),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('findOpen', () => {
    it("lists only this restaurant's open calls, longest wait first", async () => {
      const prisma = buildPrismaMock();
      prisma.serverCall.findMany.mockResolvedValue([buildCall()]);

      const result = await buildService(prisma, buildGatewayMock()).findOpen(
        RESTAURANT_ID,
      );

      const [[query]] = prisma.serverCall.findMany.mock.calls as [
        [{ where: Record<string, unknown>; orderBy: Record<string, unknown> }],
      ];
      expect(query.where).toEqual({
        restaurantId: RESTAURANT_ID,
        status: ServerCallStatus.OPEN,
      });
      expect(query.orderBy).toEqual({ createdAt: 'asc' });
      // The session id is a secret and must never reach the staff board.
      expect(result[0]).not.toHaveProperty('customerSessionId');
    });
  });

  describe('findLatestForSession', () => {
    it('returns null when this session has never called anyone', async () => {
      const prisma = buildPrismaMock();
      prisma.serverCall.findFirst.mockResolvedValue(null);

      await expect(
        buildService(prisma, buildGatewayMock()).findLatestForSession(
          SESSION_ID,
        ),
      ).resolves.toBeNull();
    });
  });
});
