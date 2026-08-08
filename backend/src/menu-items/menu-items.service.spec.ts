import { NotFoundException } from '@nestjs/common';
import { Category, MenuItem } from '@prisma/client';
import { PrismaService } from '../database';
import { MenuItemsService } from './menu-items.service';

const RESTAURANT_ID = 'restaurant-1';
const CATEGORY_ID = 'category-1';

function buildCategory(overrides: Partial<Category> = {}): Category {
  return {
    id: CATEGORY_ID,
    restaurantId: RESTAURANT_ID,
    name: 'Drinks',
    displayOrder: 0,
    createdAt: new Date('2026-01-01'),
    updatedAt: new Date('2026-01-01'),
    ...overrides,
  };
}

function buildMenuItem(overrides: Partial<MenuItem> = {}): MenuItem {
  return {
    id: 'item-1',
    restaurantId: RESTAURANT_ID,
    categoryId: CATEGORY_ID,
    name: 'Cola',
    description: null,
    price: '2.50' as unknown as MenuItem['price'],
    imageUrl: null,
    available: true,
    deletedAt: null,
    createdAt: new Date('2026-01-01'),
    updatedAt: new Date('2026-01-01'),
    ...overrides,
  };
}

function buildPrismaMock() {
  return {
    menuItem: {
      create: jest.fn(),
      findMany: jest.fn(),
      findFirst: jest.fn(),
      update: jest.fn(),
    },
    category: {
      findFirst: jest.fn(),
    },
  };
}

describe('MenuItemsService', () => {
  describe('create', () => {
    it('creates a menu item once its category is confirmed to belong to the restaurant', async () => {
      const prisma = buildPrismaMock();
      prisma.category.findFirst.mockResolvedValue(buildCategory());
      prisma.menuItem.create.mockResolvedValue(buildMenuItem());
      const service = new MenuItemsService(prisma as unknown as PrismaService);

      await service.create(RESTAURANT_ID, {
        name: 'Cola',
        price: 2.5,
        categoryId: CATEGORY_ID,
      });

      expect(prisma.category.findFirst).toHaveBeenCalledWith({
        where: { id: CATEGORY_ID, restaurantId: RESTAURANT_ID },
      });
      expect(prisma.menuItem.create).toHaveBeenCalledWith({
        data: {
          restaurantId: RESTAURANT_ID,
          categoryId: CATEGORY_ID,
          name: 'Cola',
          description: undefined,
          price: 2.5,
          imageUrl: undefined,
          available: true,
        },
      });
    });

    it("rejects a categoryId that doesn't belong to this restaurant", async () => {
      const prisma = buildPrismaMock();
      prisma.category.findFirst.mockResolvedValue(null);
      const service = new MenuItemsService(prisma as unknown as PrismaService);

      await expect(
        service.create(RESTAURANT_ID, {
          name: 'Cola',
          price: 2.5,
          categoryId: 'category-from-another-restaurant',
        }),
      ).rejects.toThrow(NotFoundException);
      expect(prisma.menuItem.create).not.toHaveBeenCalled();
    });

    it('respects an explicit available: false at creation', async () => {
      const prisma = buildPrismaMock();
      prisma.category.findFirst.mockResolvedValue(buildCategory());
      prisma.menuItem.create.mockResolvedValue(
        buildMenuItem({ available: false }),
      );
      const service = new MenuItemsService(prisma as unknown as PrismaService);

      await service.create(RESTAURANT_ID, {
        name: 'Seasonal Special',
        price: 9.99,
        categoryId: CATEGORY_ID,
        available: false,
      });

      const [[call]] = prisma.menuItem.create.mock.calls as [
        [{ data: { available: boolean } }],
      ];
      expect(call.data.available).toBe(false);
    });
  });

  it('lists only non-soft-deleted items for the restaurant', async () => {
    const prisma = buildPrismaMock();
    prisma.menuItem.findMany.mockResolvedValue([]);
    const service = new MenuItemsService(prisma as unknown as PrismaService);

    await service.findAll(RESTAURANT_ID);

    expect(prisma.menuItem.findMany).toHaveBeenCalledWith({
      where: { restaurantId: RESTAURANT_ID, deletedAt: null },
      orderBy: { name: 'asc' },
    });
  });

  describe('findOneOrThrow', () => {
    it('treats a soft-deleted item as not found for staff use', async () => {
      const prisma = buildPrismaMock();
      prisma.menuItem.findFirst.mockResolvedValue(null);
      const service = new MenuItemsService(prisma as unknown as PrismaService);

      await expect(
        service.findOneOrThrow(RESTAURANT_ID, 'item-1'),
      ).rejects.toThrow(NotFoundException);
      expect(prisma.menuItem.findFirst).toHaveBeenCalledWith({
        where: { id: 'item-1', restaurantId: RESTAURANT_ID, deletedAt: null },
      });
    });
  });

  describe('update', () => {
    it('throws NotFoundException instead of updating an item outside the restaurant', async () => {
      const prisma = buildPrismaMock();
      prisma.menuItem.findFirst.mockResolvedValue(null);
      const service = new MenuItemsService(prisma as unknown as PrismaService);

      await expect(
        service.update(RESTAURANT_ID, 'item-1', { available: false }),
      ).rejects.toThrow(NotFoundException);
      expect(prisma.menuItem.update).not.toHaveBeenCalled();
    });

    it('re-validates a new categoryId belongs to the same restaurant', async () => {
      const prisma = buildPrismaMock();
      prisma.menuItem.findFirst.mockResolvedValue(buildMenuItem());
      prisma.category.findFirst.mockResolvedValue(null);
      const service = new MenuItemsService(prisma as unknown as PrismaService);

      await expect(
        service.update(RESTAURANT_ID, 'item-1', {
          categoryId: 'category-from-another-restaurant',
        }),
      ).rejects.toThrow(NotFoundException);
      expect(prisma.menuItem.update).not.toHaveBeenCalled();
    });

    it('toggles availability via a plain PATCH field', async () => {
      const prisma = buildPrismaMock();
      prisma.menuItem.findFirst.mockResolvedValue(buildMenuItem());
      prisma.menuItem.update.mockResolvedValue(
        buildMenuItem({ available: false }),
      );
      const service = new MenuItemsService(prisma as unknown as PrismaService);

      const result = await service.update(RESTAURANT_ID, 'item-1', {
        available: false,
      });

      expect(result.available).toBe(false);
    });
  });

  describe('remove', () => {
    it('soft-deletes by setting deletedAt, never a hard delete', async () => {
      const prisma = buildPrismaMock();
      prisma.menuItem.findFirst.mockResolvedValue(buildMenuItem());
      prisma.menuItem.update.mockResolvedValue(
        buildMenuItem({ deletedAt: new Date() }),
      );
      const service = new MenuItemsService(prisma as unknown as PrismaService);

      await service.remove(RESTAURANT_ID, 'item-1');

      const [[call]] = prisma.menuItem.update.mock.calls as [
        [{ where: { id: string }; data: { deletedAt: Date } }],
      ];
      expect(call.where).toEqual({ id: 'item-1' });
      expect(call.data.deletedAt).toBeInstanceOf(Date);
    });

    it('throws NotFoundException instead of deleting an item outside the restaurant', async () => {
      const prisma = buildPrismaMock();
      prisma.menuItem.findFirst.mockResolvedValue(null);
      const service = new MenuItemsService(prisma as unknown as PrismaService);

      await expect(service.remove(RESTAURANT_ID, 'item-1')).rejects.toThrow(
        NotFoundException,
      );
      expect(prisma.menuItem.update).not.toHaveBeenCalled();
    });
  });
});
