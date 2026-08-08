import { PrismaService } from '../database';
import { MenuService } from './menu.service';

const RESTAURANT_ID = 'restaurant-1';

function buildPrismaMock() {
  return {
    category: {
      findMany: jest.fn(),
    },
  };
}

describe('MenuService', () => {
  it('hides categories with no matching (available, non-deleted) items', async () => {
    const prisma = buildPrismaMock();
    prisma.category.findMany.mockResolvedValue([
      { id: 'cat-1', name: 'Drinks', menuItems: [] },
      {
        id: 'cat-2',
        name: 'Pizza',
        menuItems: [
          {
            id: 'item-1',
            name: 'Margherita',
            description: null,
            price: '9.50',
            imageUrl: null,
          },
        ],
      },
    ]);
    const service = new MenuService(prisma as unknown as PrismaService);

    const result = await service.getMenu(RESTAURANT_ID);

    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('cat-2');
  });

  it('maps items to the public shape only — no internal fields like restaurantId/available leak', async () => {
    const prisma = buildPrismaMock();
    prisma.category.findMany.mockResolvedValue([
      {
        id: 'cat-1',
        name: 'Pizza',
        menuItems: [
          {
            id: 'item-1',
            name: 'Margherita',
            description: 'Classic',
            price: '9.50',
            imageUrl: 'https://example.test/pizza.jpg',
          },
        ],
      },
    ]);
    const service = new MenuService(prisma as unknown as PrismaService);

    const result = await service.getMenu(RESTAURANT_ID);

    expect(result[0].items[0]).toEqual({
      id: 'item-1',
      name: 'Margherita',
      description: 'Classic',
      price: '9.50',
      imageUrl: 'https://example.test/pizza.jpg',
    });
  });

  it('scopes the query to the given restaurant and excludes unavailable/deleted items', async () => {
    const prisma = buildPrismaMock();
    prisma.category.findMany.mockResolvedValue([]);
    const service = new MenuService(prisma as unknown as PrismaService);

    await service.getMenu(RESTAURANT_ID);

    const [[call]] = prisma.category.findMany.mock.calls as [
      [
        {
          where: { restaurantId: string };
          include: { menuItems: { where: Record<string, unknown> } };
        },
      ],
    ];
    expect(call.where).toEqual({ restaurantId: RESTAURANT_ID });
    expect(call.include.menuItems.where).toEqual({
      deletedAt: null,
      available: true,
    });
  });

  it('adds a case-insensitive name/description search filter when provided', async () => {
    const prisma = buildPrismaMock();
    prisma.category.findMany.mockResolvedValue([]);
    const service = new MenuService(prisma as unknown as PrismaService);

    await service.getMenu(RESTAURANT_ID, '  margherita  ');

    const [[call]] = prisma.category.findMany.mock.calls as [
      [{ include: { menuItems: { where: { OR?: unknown[] } } } }],
    ];
    expect(call.include.menuItems.where.OR).toEqual([
      { name: { contains: 'margherita', mode: 'insensitive' } },
      { description: { contains: 'margherita', mode: 'insensitive' } },
    ]);
  });
});
