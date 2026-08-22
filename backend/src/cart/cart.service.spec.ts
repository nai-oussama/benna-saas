import { ConflictException, NotFoundException } from '@nestjs/common';
import { CartItem, MenuItem, Prisma } from '@prisma/client';
import { PrismaService } from '../database';
import { CartService } from './cart.service';

const RESTAURANT_ID = 'restaurant-1';
const SESSION_ID = 'session-1';

function buildMenuItem(overrides: Partial<MenuItem> = {}): MenuItem {
  return {
    id: 'item-1',
    restaurantId: RESTAURANT_ID,
    categoryId: 'category-1',
    name: 'Cola',
    description: null,
    price: new Prisma.Decimal('2.50'),
    imageUrl: null,
    available: true,
    deletedAt: null,
    createdAt: new Date('2026-01-01'),
    updatedAt: new Date('2026-01-01'),
    ...overrides,
  };
}

function buildCartItem(overrides: Partial<CartItem> = {}): CartItem {
  return {
    id: 'cart-item-1',
    customerSessionId: SESSION_ID,
    restaurantId: RESTAURANT_ID,
    menuItemId: 'item-1',
    quantity: 1,
    notes: null,
    createdAt: new Date('2026-01-01'),
    updatedAt: new Date('2026-01-01'),
    ...overrides,
  };
}

function buildPrismaMock() {
  return {
    cartItem: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      upsert: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    menuItem: {
      findFirst: jest.fn(),
    },
  };
}

describe('CartService', () => {
  describe('getCart', () => {
    it('computes line totals and the cart total using Decimal arithmetic, not floats', async () => {
      const prisma = buildPrismaMock();
      prisma.cartItem.findMany.mockResolvedValue([
        {
          ...buildCartItem({ id: 'a', quantity: 3 }),
          menuItem: buildMenuItem({ price: new Prisma.Decimal('2.50') }),
        },
        {
          ...buildCartItem({ id: 'b', menuItemId: 'item-2', quantity: 2 }),
          menuItem: buildMenuItem({
            id: 'item-2',
            name: 'Fries',
            price: new Prisma.Decimal('3.30'),
          }),
        },
      ]);
      const service = new CartService(prisma as unknown as PrismaService);

      const cart = await service.getCart(SESSION_ID);

      expect(cart.items[0].lineTotal.toFixed(2)).toBe('7.50');
      expect(cart.items[1].lineTotal.toFixed(2)).toBe('6.60');
      expect(cart.totalPrice.toFixed(2)).toBe('14.10');
      expect(cart.itemCount).toBe(5);
    });

    it('flags an item as unavailable if it has since gone out of stock or been removed', async () => {
      const prisma = buildPrismaMock();
      prisma.cartItem.findMany.mockResolvedValue([
        {
          ...buildCartItem({ id: 'a' }),
          menuItem: buildMenuItem({ available: false }),
        },
        {
          ...buildCartItem({ id: 'b', menuItemId: 'item-2' }),
          menuItem: buildMenuItem({ id: 'item-2', deletedAt: new Date() }),
        },
        {
          ...buildCartItem({ id: 'c', menuItemId: 'item-3' }),
          menuItem: buildMenuItem({ id: 'item-3' }),
        },
      ]);
      const service = new CartService(prisma as unknown as PrismaService);

      const cart = await service.getCart(SESSION_ID);

      expect(cart.items.map((item) => item.available)).toEqual([
        false,
        false,
        true,
      ]);
    });
  });

  describe('addItem', () => {
    it("rejects a menuItemId that doesn't belong to the session's restaurant", async () => {
      const prisma = buildPrismaMock();
      prisma.menuItem.findFirst.mockResolvedValue(null);
      const service = new CartService(prisma as unknown as PrismaService);

      await expect(
        service.addItem(
          {
            sessionId: SESSION_ID,
            restaurantId: RESTAURANT_ID,
            tableId: 't1',
            qrToken: 'qr-token-1',
          },
          { menuItemId: 'item-from-elsewhere' },
        ),
      ).rejects.toThrow(NotFoundException);
      expect(prisma.cartItem.upsert).not.toHaveBeenCalled();
    });

    it('rejects adding a currently unavailable item', async () => {
      const prisma = buildPrismaMock();
      prisma.menuItem.findFirst.mockResolvedValue(
        buildMenuItem({ available: false }),
      );
      const service = new CartService(prisma as unknown as PrismaService);

      await expect(
        service.addItem(
          {
            sessionId: SESSION_ID,
            restaurantId: RESTAURANT_ID,
            tableId: 't1',
            qrToken: 'qr-token-1',
          },
          { menuItemId: 'item-1' },
        ),
      ).rejects.toThrow(ConflictException);
      expect(prisma.cartItem.upsert).not.toHaveBeenCalled();
    });

    it('upserts on (session, menuItem), incrementing quantity and defaulting to 1', async () => {
      const prisma = buildPrismaMock();
      prisma.menuItem.findFirst.mockResolvedValue(buildMenuItem());
      prisma.cartItem.upsert.mockResolvedValue(buildCartItem());
      const service = new CartService(prisma as unknown as PrismaService);

      await service.addItem(
        {
          sessionId: SESSION_ID,
          restaurantId: RESTAURANT_ID,
          tableId: 't1',
          qrToken: 'qr-token-1',
        },
        { menuItemId: 'item-1', notes: 'extra ice' },
      );

      expect(prisma.cartItem.upsert).toHaveBeenCalledWith({
        where: {
          customerSessionId_menuItemId: {
            customerSessionId: SESSION_ID,
            menuItemId: 'item-1',
          },
        },
        create: {
          customerSessionId: SESSION_ID,
          restaurantId: RESTAURANT_ID,
          menuItemId: 'item-1',
          quantity: 1,
          notes: 'extra ice',
        },
        update: {
          quantity: { increment: 1 },
          notes: 'extra ice',
        },
      });
    });

    it('does not overwrite existing notes when a re-add omits them', async () => {
      const prisma = buildPrismaMock();
      prisma.menuItem.findFirst.mockResolvedValue(buildMenuItem());
      prisma.cartItem.upsert.mockResolvedValue(buildCartItem());
      const service = new CartService(prisma as unknown as PrismaService);

      await service.addItem(
        {
          sessionId: SESSION_ID,
          restaurantId: RESTAURANT_ID,
          tableId: 't1',
          qrToken: 'qr-token-1',
        },
        { menuItemId: 'item-1' },
      );

      const [[call]] = prisma.cartItem.upsert.mock.calls as [
        [{ update: { notes: unknown } }],
      ];
      expect(call.update.notes).toBeUndefined();
    });
  });

  describe('updateItem', () => {
    it('throws NotFoundException for a cart item belonging to a different session', async () => {
      const prisma = buildPrismaMock();
      prisma.cartItem.findFirst.mockResolvedValue(null);
      const service = new CartService(prisma as unknown as PrismaService);

      await expect(
        service.updateItem(SESSION_ID, 'cart-item-1', { quantity: 2 }),
      ).rejects.toThrow(NotFoundException);
      expect(prisma.cartItem.update).not.toHaveBeenCalled();
    });

    it('updates quantity/notes for an owned cart item', async () => {
      const prisma = buildPrismaMock();
      prisma.cartItem.findFirst.mockResolvedValue(buildCartItem());
      prisma.cartItem.update.mockResolvedValue(buildCartItem({ quantity: 4 }));
      const service = new CartService(prisma as unknown as PrismaService);

      const result = await service.updateItem(SESSION_ID, 'cart-item-1', {
        quantity: 4,
      });

      expect(prisma.cartItem.update).toHaveBeenCalledWith({
        where: { id: 'cart-item-1' },
        data: { quantity: 4, notes: undefined },
      });
      expect(result.quantity).toBe(4);
    });
  });

  describe('removeItem', () => {
    it('throws NotFoundException for a cart item belonging to a different session', async () => {
      const prisma = buildPrismaMock();
      prisma.cartItem.findFirst.mockResolvedValue(null);
      const service = new CartService(prisma as unknown as PrismaService);

      await expect(
        service.removeItem(SESSION_ID, 'cart-item-1'),
      ).rejects.toThrow(NotFoundException);
      expect(prisma.cartItem.delete).not.toHaveBeenCalled();
    });

    it('deletes an owned cart item', async () => {
      const prisma = buildPrismaMock();
      prisma.cartItem.findFirst.mockResolvedValue(buildCartItem());
      const service = new CartService(prisma as unknown as PrismaService);

      await service.removeItem(SESSION_ID, 'cart-item-1');

      expect(prisma.cartItem.delete).toHaveBeenCalledWith({
        where: { id: 'cart-item-1' },
      });
    });
  });
});
