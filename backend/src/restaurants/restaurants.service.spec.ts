import { Logger, NotFoundException } from '@nestjs/common';
import { Restaurant } from '@prisma/client';
import { PrismaService } from '../database';
import { SubscriptionsService } from '../subscriptions/subscriptions.service';
import { RestaurantsService } from './restaurants.service';

function buildRestaurant(overrides: Partial<Restaurant> = {}): Restaurant {
  return {
    id: 'restaurant-1',
    name: 'Test Restaurant',
    logoUrl: null,
    address: null,
    phone: null,
    themeColor: null,
    currency: 'USD',
    openingHours: null,
    description: null,
    cuisine: null,
    coverImageUrl: null,
    latitude: null,
    longitude: null,
    deliveryEnabled: false,
    createdAt: new Date('2026-01-01'),
    updatedAt: new Date('2026-01-01'),
    ...overrides,
  };
}

function buildPrismaMock() {
  const restaurant = {
    create: jest.fn(),
    findMany: jest.fn(),
    findUnique: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
  };

  // remove() clears the restaurant's orders before deleting it, so the
  // transaction has to expose that delegate too — see the ordering test.
  const order = {
    deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
  };

  // create() now writes the restaurant and provisions its subscription
  // together (see RestaurantsService.create), so the client needs a
  // transaction. It is a pass-through here — the assertions below still
  // see the same `restaurant.create` call they always did, and that the
  // transaction is genuinely atomic is a property of Prisma rather than
  // something a mock can prove.
  const $transaction = jest.fn(
    (
      callback: (tx: {
        restaurant: typeof restaurant;
        order: typeof order;
      }) => unknown,
    ) => callback({ restaurant, order }),
  );

  return { restaurant, order, $transaction };
}

/**
 * Creating a restaurant provisions its subscription in the same
 * transaction, so the service takes a billing collaborator. Stubbed here
 * — what provisioning decides (trial or no trial) is tested against real
 * trial history in src/subscriptions and in the e2e suite.
 */
function stubSubscriptions() {
  return {
    provision: jest.fn().mockResolvedValue(undefined),
  } as unknown as SubscriptionsService;
}

describe('RestaurantsService', () => {
  // remove() reports what it destroyed, deliberately and loudly. Silenced
  // so the run says only what actually went wrong.
  beforeAll(() => {
    jest.spyOn(Logger.prototype, 'log').mockImplementation();
    jest.spyOn(Logger.prototype, 'warn').mockImplementation();
  });

  afterAll(() => {
    jest.restoreAllMocks();
  });

  it('creates a restaurant', async () => {
    const prisma = buildPrismaMock();
    const restaurant = buildRestaurant();
    prisma.restaurant.create.mockResolvedValue(restaurant);
    const service = new RestaurantsService(
      prisma as unknown as PrismaService,
      stubSubscriptions(),
    );

    const result = await service.create({
      name: 'Test Restaurant',
      currency: 'USD',
    });

    expect(result).toEqual(restaurant);
    expect(prisma.restaurant.create).toHaveBeenCalledWith({
      data: {
        name: 'Test Restaurant',
        currency: 'USD',
        openingHours: undefined,
      },
    });
  });

  it('lists all restaurants ordered by creation time', async () => {
    const prisma = buildPrismaMock();
    prisma.restaurant.findMany.mockResolvedValue([]);
    const service = new RestaurantsService(
      prisma as unknown as PrismaService,
      stubSubscriptions(),
    );

    await service.findAll();

    expect(prisma.restaurant.findMany).toHaveBeenCalledWith({
      orderBy: { createdAt: 'asc' },
    });
  });

  describe('findOneOrThrow', () => {
    it('returns the restaurant when it exists', async () => {
      const prisma = buildPrismaMock();
      const restaurant = buildRestaurant();
      prisma.restaurant.findUnique.mockResolvedValue(restaurant);
      const service = new RestaurantsService(
        prisma as unknown as PrismaService,
        stubSubscriptions(),
      );

      await expect(service.findOneOrThrow('restaurant-1')).resolves.toEqual(
        restaurant,
      );
    });

    it('throws NotFoundException when it does not exist', async () => {
      const prisma = buildPrismaMock();
      prisma.restaurant.findUnique.mockResolvedValue(null);
      const service = new RestaurantsService(
        prisma as unknown as PrismaService,
        stubSubscriptions(),
      );

      await expect(service.findOneOrThrow('missing-id')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('update', () => {
    it('throws NotFoundException instead of updating a nonexistent restaurant', async () => {
      const prisma = buildPrismaMock();
      prisma.restaurant.findUnique.mockResolvedValue(null);
      const service = new RestaurantsService(
        prisma as unknown as PrismaService,
        stubSubscriptions(),
      );

      await expect(
        service.update('missing-id', { name: 'New Name' }),
      ).rejects.toThrow(NotFoundException);
      expect(prisma.restaurant.update).not.toHaveBeenCalled();
    });

    it('updates an existing restaurant', async () => {
      const prisma = buildPrismaMock();
      const restaurant = buildRestaurant();
      prisma.restaurant.findUnique.mockResolvedValue(restaurant);
      prisma.restaurant.update.mockResolvedValue({
        ...restaurant,
        name: 'New Name',
      });
      const service = new RestaurantsService(
        prisma as unknown as PrismaService,
        stubSubscriptions(),
      );

      const result = await service.update('restaurant-1', { name: 'New Name' });

      expect(result.name).toBe('New Name');
    });
  });

  describe('remove', () => {
    it('throws NotFoundException instead of deleting a nonexistent restaurant', async () => {
      const prisma = buildPrismaMock();
      prisma.restaurant.findUnique.mockResolvedValue(null);
      const service = new RestaurantsService(
        prisma as unknown as PrismaService,
        stubSubscriptions(),
      );

      await expect(service.remove('missing-id')).rejects.toThrow(
        NotFoundException,
      );
      expect(prisma.restaurant.delete).not.toHaveBeenCalled();
    });

    it('deletes an existing restaurant', async () => {
      const prisma = buildPrismaMock();
      const restaurant = buildRestaurant();
      prisma.restaurant.findUnique.mockResolvedValue(restaurant);
      const service = new RestaurantsService(
        prisma as unknown as PrismaService,
        stubSubscriptions(),
      );

      await service.remove('restaurant-1');

      expect(prisma.restaurant.delete).toHaveBeenCalledWith({
        where: { id: 'restaurant-1' },
      });
    });

    /**
     * The regression this exists for.
     *
     * Deleting the restaurant on its own fails with
     * `order_items_menuItemId_fkey`: `menu_items` cascade from the
     * restaurant, `order_items` reference them under `Restrict`, and
     * Restrict is checked immediately — so it fires even though those
     * same rows were about to be removed by the `orders` cascade a
     * moment later.
     *
     * Clearing the orders first is what avoids it, and *first* is the
     * entire point: the same two statements in the opposite order fail
     * exactly as the one-liner did. Hence the ordering assertion rather
     * than two independent "was called" checks.
     */
    it('clears the restaurant’s orders before deleting it, in one transaction', async () => {
      const prisma = buildPrismaMock();
      prisma.restaurant.findUnique.mockResolvedValue(buildRestaurant());
      prisma.order.deleteMany.mockResolvedValue({ count: 3 });
      const service = new RestaurantsService(
        prisma as unknown as PrismaService,
        stubSubscriptions(),
      );

      await service.remove('restaurant-1');

      expect(prisma.order.deleteMany).toHaveBeenCalledWith({
        where: { restaurantId: 'restaurant-1' },
      });
      expect(prisma.order.deleteMany.mock.invocationCallOrder[0]).toBeLessThan(
        prisma.restaurant.delete.mock.invocationCallOrder[0],
      );

      // Both inside the same transaction: a half-finished teardown that
      // destroyed the orders and then failed to remove the restaurant
      // would leave a live tenant with its history gone.
      expect(prisma.$transaction).toHaveBeenCalled();
    });
  });
});
