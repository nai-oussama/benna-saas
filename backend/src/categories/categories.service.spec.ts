import { ConflictException, NotFoundException } from '@nestjs/common';
import { Category, Prisma } from '@prisma/client';
import { PrismaService } from '../database';
import { CategoriesService } from './categories.service';

const RESTAURANT_ID = 'restaurant-1';

function buildCategory(overrides: Partial<Category> = {}): Category {
  return {
    id: 'category-1',
    restaurantId: RESTAURANT_ID,
    name: 'Drinks',
    displayOrder: 0,
    createdAt: new Date('2026-01-01'),
    updatedAt: new Date('2026-01-01'),
    ...overrides,
  };
}

function buildPrismaMock() {
  return {
    category: {
      create: jest.fn(),
      count: jest.fn(),
      findMany: jest.fn(),
      findFirst: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    menuItem: {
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

describe('CategoriesService', () => {
  describe('create', () => {
    it('appends to the end of the list when displayOrder is omitted', async () => {
      const prisma = buildPrismaMock();
      prisma.category.count.mockResolvedValue(3);
      prisma.category.create.mockResolvedValue(
        buildCategory({ displayOrder: 3 }),
      );
      const service = new CategoriesService(prisma as unknown as PrismaService);

      await service.create(RESTAURANT_ID, { name: 'Desserts' });

      expect(prisma.category.create).toHaveBeenCalledWith({
        data: {
          restaurantId: RESTAURANT_ID,
          name: 'Desserts',
          displayOrder: 3,
        },
      });
    });

    it('uses an explicit displayOrder when provided', async () => {
      const prisma = buildPrismaMock();
      prisma.category.create.mockResolvedValue(
        buildCategory({ displayOrder: 5 }),
      );
      const service = new CategoriesService(prisma as unknown as PrismaService);

      await service.create(RESTAURANT_ID, {
        name: 'Desserts',
        displayOrder: 5,
      });

      expect(prisma.category.count).not.toHaveBeenCalled();
      expect(prisma.category.create).toHaveBeenCalledWith({
        data: {
          restaurantId: RESTAURANT_ID,
          name: 'Desserts',
          displayOrder: 5,
        },
      });
    });

    it('maps a duplicate name to ConflictException, not a raw 500', async () => {
      const prisma = buildPrismaMock();
      prisma.category.count.mockResolvedValue(0);
      prisma.category.create.mockRejectedValue(buildDuplicateError());
      const service = new CategoriesService(prisma as unknown as PrismaService);

      await expect(
        service.create(RESTAURANT_ID, { name: 'Drinks' }),
      ).rejects.toThrow(ConflictException);
    });
  });

  it('lists categories ordered by displayOrder then name', async () => {
    const prisma = buildPrismaMock();
    prisma.category.findMany.mockResolvedValue([]);
    const service = new CategoriesService(prisma as unknown as PrismaService);

    await service.findAll(RESTAURANT_ID);

    expect(prisma.category.findMany).toHaveBeenCalledWith({
      where: { restaurantId: RESTAURANT_ID },
      orderBy: [{ displayOrder: 'asc' }, { name: 'asc' }],
    });
  });

  describe('findOneOrThrow', () => {
    it('throws NotFoundException for a category in a different restaurant', async () => {
      const prisma = buildPrismaMock();
      prisma.category.findFirst.mockResolvedValue(null);
      const service = new CategoriesService(prisma as unknown as PrismaService);

      await expect(
        service.findOneOrThrow('other-restaurant', 'category-1'),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('update', () => {
    it('throws NotFoundException instead of updating a category outside the restaurant', async () => {
      const prisma = buildPrismaMock();
      prisma.category.findFirst.mockResolvedValue(null);
      const service = new CategoriesService(prisma as unknown as PrismaService);

      await expect(
        service.update(RESTAURANT_ID, 'category-1', { name: 'New Name' }),
      ).rejects.toThrow(NotFoundException);
      expect(prisma.category.update).not.toHaveBeenCalled();
    });

    it('maps a duplicate name on rename to ConflictException', async () => {
      const prisma = buildPrismaMock();
      prisma.category.findFirst.mockResolvedValue(buildCategory());
      prisma.category.update.mockRejectedValue(buildDuplicateError());
      const service = new CategoriesService(prisma as unknown as PrismaService);

      await expect(
        service.update(RESTAURANT_ID, 'category-1', { name: 'Drinks' }),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('remove', () => {
    it('throws NotFoundException instead of deleting a category outside the restaurant', async () => {
      const prisma = buildPrismaMock();
      prisma.category.findFirst.mockResolvedValue(null);
      const service = new CategoriesService(prisma as unknown as PrismaService);

      await expect(service.remove(RESTAURANT_ID, 'category-1')).rejects.toThrow(
        NotFoundException,
      );
      expect(prisma.category.delete).not.toHaveBeenCalled();
    });

    it('refuses to delete a category that still has active menu items', async () => {
      const prisma = buildPrismaMock();
      prisma.category.findFirst.mockResolvedValue(buildCategory());
      prisma.menuItem.count.mockResolvedValue(2);
      const service = new CategoriesService(prisma as unknown as PrismaService);

      await expect(service.remove(RESTAURANT_ID, 'category-1')).rejects.toThrow(
        ConflictException,
      );
      expect(prisma.category.delete).not.toHaveBeenCalled();
    });

    it('allows deleting a category whose items are all soft-deleted (none active)', async () => {
      const prisma = buildPrismaMock();
      prisma.category.findFirst.mockResolvedValue(buildCategory());
      prisma.menuItem.count.mockResolvedValue(0);
      const service = new CategoriesService(prisma as unknown as PrismaService);

      await service.remove(RESTAURANT_ID, 'category-1');

      expect(prisma.menuItem.count).toHaveBeenCalledWith({
        where: { categoryId: 'category-1', deletedAt: null },
      });
      expect(prisma.category.delete).toHaveBeenCalledWith({
        where: { id: 'category-1' },
      });
    });
  });
});
