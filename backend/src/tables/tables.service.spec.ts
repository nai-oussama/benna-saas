import { ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma, Table, TableStatus } from '@prisma/client';
import { PrismaService } from '../database';
import { TablesService } from './tables.service';

const RESTAURANT_ID = 'restaurant-1';

function buildTable(overrides: Partial<Table> = {}): Table {
  return {
    id: 'table-1',
    restaurantId: RESTAURANT_ID,
    tableNumber: '1',
    qrToken: '11111111-1111-4111-8111-111111111111',
    status: TableStatus.FREE,
    createdAt: new Date('2026-01-01'),
    updatedAt: new Date('2026-01-01'),
    ...overrides,
  };
}

function buildPrismaMock() {
  return {
    table: {
      create: jest.fn(),
      findMany: jest.fn(),
      findFirst: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    order: {
      count: jest.fn(),
    },
  };
}

function buildDuplicateError(): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
    code: 'P2002',
    clientVersion: '7.9.1',
  });
}

describe('TablesService', () => {
  it('creates a table scoped to the given restaurant', async () => {
    const prisma = buildPrismaMock();
    const table = buildTable();
    prisma.table.create.mockResolvedValue(table);
    const service = new TablesService(prisma as unknown as PrismaService);

    const result = await service.create(RESTAURANT_ID, { tableNumber: '1' });

    expect(result).toEqual(table);
    expect(prisma.table.create).toHaveBeenCalledWith({
      data: { restaurantId: RESTAURANT_ID, tableNumber: '1' },
    });
  });

  it('maps a duplicate table number to ConflictException, not a raw 500', async () => {
    const prisma = buildPrismaMock();
    prisma.table.create.mockRejectedValue(buildDuplicateError());
    const service = new TablesService(prisma as unknown as PrismaService);

    await expect(
      service.create(RESTAURANT_ID, { tableNumber: '1' }),
    ).rejects.toThrow(ConflictException);
  });

  it('lists tables scoped to the given restaurant only', async () => {
    const prisma = buildPrismaMock();
    prisma.table.findMany.mockResolvedValue([]);
    const service = new TablesService(prisma as unknown as PrismaService);

    await service.findAll(RESTAURANT_ID);

    expect(prisma.table.findMany).toHaveBeenCalledWith({
      where: { restaurantId: RESTAURANT_ID },
      orderBy: { createdAt: 'asc' },
    });
  });

  describe('findOneOrThrow', () => {
    it('filters by id AND restaurantId together in a single query', async () => {
      const prisma = buildPrismaMock();
      const table = buildTable();
      prisma.table.findFirst.mockResolvedValue(table);
      const service = new TablesService(prisma as unknown as PrismaService);

      await service.findOneOrThrow(RESTAURANT_ID, 'table-1');

      expect(prisma.table.findFirst).toHaveBeenCalledWith({
        where: { id: 'table-1', restaurantId: RESTAURANT_ID },
      });
    });

    it('throws NotFoundException for a table that exists but belongs to a different restaurant', async () => {
      const prisma = buildPrismaMock();
      // findFirst with a mismatched restaurantId returns null at the DB
      // level — the mock just reflects that.
      prisma.table.findFirst.mockResolvedValue(null);
      const service = new TablesService(prisma as unknown as PrismaService);

      await expect(
        service.findOneOrThrow('other-restaurant', 'table-1'),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('update', () => {
    it('throws NotFoundException instead of updating a table outside the restaurant', async () => {
      const prisma = buildPrismaMock();
      prisma.table.findFirst.mockResolvedValue(null);
      const service = new TablesService(prisma as unknown as PrismaService);

      await expect(
        service.update(RESTAURANT_ID, 'table-1', { tableNumber: '2' }),
      ).rejects.toThrow(NotFoundException);
      expect(prisma.table.update).not.toHaveBeenCalled();
    });

    it('maps a duplicate table number on update to ConflictException', async () => {
      const prisma = buildPrismaMock();
      prisma.table.findFirst.mockResolvedValue(buildTable());
      prisma.table.update.mockRejectedValue(buildDuplicateError());
      const service = new TablesService(prisma as unknown as PrismaService);

      await expect(
        service.update(RESTAURANT_ID, 'table-1', { tableNumber: '2' }),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('remove', () => {
    it('throws NotFoundException instead of deleting a table outside the restaurant', async () => {
      const prisma = buildPrismaMock();
      prisma.table.findFirst.mockResolvedValue(null);
      const service = new TablesService(prisma as unknown as PrismaService);

      await expect(service.remove(RESTAURANT_ID, 'table-1')).rejects.toThrow(
        NotFoundException,
      );
      expect(prisma.table.delete).not.toHaveBeenCalled();
    });

    it('refuses to delete a table that has any order history', async () => {
      const prisma = buildPrismaMock();
      prisma.table.findFirst.mockResolvedValue(buildTable());
      prisma.order.count.mockResolvedValue(1);
      const service = new TablesService(prisma as unknown as PrismaService);

      await expect(service.remove(RESTAURANT_ID, 'table-1')).rejects.toThrow(
        ConflictException,
      );
      expect(prisma.table.delete).not.toHaveBeenCalled();
    });

    it('allows deleting a table with no order history at all', async () => {
      const prisma = buildPrismaMock();
      prisma.table.findFirst.mockResolvedValue(buildTable());
      prisma.order.count.mockResolvedValue(0);
      const service = new TablesService(prisma as unknown as PrismaService);

      await service.remove(RESTAURANT_ID, 'table-1');

      expect(prisma.order.count).toHaveBeenCalledWith({
        where: { tableId: 'table-1' },
      });
      expect(prisma.table.delete).toHaveBeenCalledWith({
        where: { id: 'table-1' },
      });
    });
  });

  describe('regenerateQrToken', () => {
    it('replaces qrToken with a freshly generated UUID', async () => {
      const prisma = buildPrismaMock();
      const table = buildTable();
      prisma.table.findFirst.mockResolvedValue(table);
      prisma.table.update.mockImplementation(
        ({ data }: { data: { qrToken: string } }) =>
          Promise.resolve({ ...table, qrToken: data.qrToken }),
      );
      const service = new TablesService(prisma as unknown as PrismaService);

      const result = await service.regenerateQrToken(RESTAURANT_ID, 'table-1');

      expect(result.qrToken).not.toBe(table.qrToken);
      expect(result.qrToken).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
      );
    });

    it('throws NotFoundException instead of regenerating a token for a table outside the restaurant', async () => {
      const prisma = buildPrismaMock();
      prisma.table.findFirst.mockResolvedValue(null);
      const service = new TablesService(prisma as unknown as PrismaService);

      await expect(
        service.regenerateQrToken(RESTAURANT_ID, 'table-1'),
      ).rejects.toThrow(NotFoundException);
      expect(prisma.table.update).not.toHaveBeenCalled();
    });
  });
});
