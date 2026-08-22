import { NotFoundException } from '@nestjs/common';
import { Prisma, Restaurant } from '@prisma/client';
import { PrismaService } from '../database';
import { MenuService } from '../menu/menu.service';
import { DiscoveryService } from './discovery.service';

// Algiers city centre, used as the customer's position in distance tests.
const CUSTOMER = { lat: 36.7538, lng: 3.0588 };

function buildRestaurant(overrides: Partial<Restaurant> = {}): Restaurant {
  return {
    id: 'restaurant-1',
    name: 'Test Restaurant',
    logoUrl: null,
    address: null,
    phone: null,
    themeColor: null,
    currency: 'DZD',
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
  return {
    restaurant: {
      findMany: jest.fn().mockResolvedValue([]),
      findUnique: jest.fn(),
    },
    review: {
      groupBy: jest.fn().mockResolvedValue([]),
      findMany: jest.fn().mockResolvedValue([]),
    },
  };
}

function buildMenuMock() {
  return { getMenu: jest.fn().mockResolvedValue([]) };
}

function buildService(
  prisma: ReturnType<typeof buildPrismaMock>,
  menu: ReturnType<typeof buildMenuMock> = buildMenuMock(),
) {
  return new DiscoveryService(
    prisma as unknown as PrismaService,
    menu as unknown as MenuService,
  );
}

function ratingRow(restaurantId: string, avg: number, count: number) {
  return {
    restaurantId,
    _avg: { rating: avg },
    _count: { _all: count },
  };
}

describe('DiscoveryService', () => {
  describe('list', () => {
    it('sorts by rating by default, with unrated restaurants last', async () => {
      const prisma = buildPrismaMock();
      prisma.restaurant.findMany.mockResolvedValue([
        buildRestaurant({ id: 'unrated', name: 'Brand New' }),
        buildRestaurant({ id: 'good', name: 'Good' }),
        buildRestaurant({ id: 'best', name: 'Best' }),
      ]);
      prisma.review.groupBy.mockResolvedValue([
        ratingRow('good', 4.2, 10),
        ratingRow('best', 4.8, 3),
      ]);

      const result = await buildService(prisma).list({});

      expect(result.map((r) => r.id)).toEqual(['best', 'good', 'unrated']);
      expect(result[0]).toMatchObject({ rating: 4.8, reviewCount: 3 });
      expect(result[2]).toMatchObject({ rating: null, reviewCount: 0 });
    });

    it('breaks equal ratings on review count', async () => {
      const prisma = buildPrismaMock();
      prisma.restaurant.findMany.mockResolvedValue([
        buildRestaurant({ id: 'one-review', name: 'One' }),
        buildRestaurant({ id: 'many-reviews', name: 'Many' }),
      ]);
      prisma.review.groupBy.mockResolvedValue([
        ratingRow('one-review', 5, 1),
        ratingRow('many-reviews', 5, 120),
      ]);

      const result = await buildService(prisma).list({});

      expect(result.map((r) => r.id)).toEqual(['many-reviews', 'one-review']);
    });

    it('rounds the average rating to one decimal', async () => {
      const prisma = buildPrismaMock();
      prisma.restaurant.findMany.mockResolvedValue([buildRestaurant()]);
      prisma.review.groupBy.mockResolvedValue([
        ratingRow('restaurant-1', 4.333333333, 3),
      ]);

      const [result] = await buildService(prisma).list({});

      expect(result.rating).toBe(4.3);
    });

    it('sorts by distance when the customer sent coordinates', async () => {
      const prisma = buildPrismaMock();
      prisma.restaurant.findMany.mockResolvedValue([
        // ~11 km east of the customer.
        buildRestaurant({
          id: 'far',
          name: 'Far',
          latitude: CUSTOMER.lat,
          longitude: CUSTOMER.lng + 0.12,
        }),
        // ~1 km east of the customer.
        buildRestaurant({
          id: 'near',
          name: 'Near',
          latitude: CUSTOMER.lat,
          longitude: CUSTOMER.lng + 0.011,
        }),
      ]);

      const result = await buildService(prisma).list({
        lat: CUSTOMER.lat,
        lng: CUSTOMER.lng,
        sort: 'nearest',
      });

      expect(result.map((r) => r.id)).toEqual(['near', 'far']);
      expect(result[0].distanceKm).toBeCloseTo(1, 0);
      expect(result[1].distanceKm).toBeCloseTo(10.7, 0);
    });

    it('ranks restaurants with no coordinates after every located one', async () => {
      const prisma = buildPrismaMock();
      prisma.restaurant.findMany.mockResolvedValue([
        buildRestaurant({ id: 'unlocated', name: 'Unlocated' }),
        buildRestaurant({
          id: 'located',
          name: 'Located',
          latitude: CUSTOMER.lat + 0.5,
          longitude: CUSTOMER.lng + 0.5,
        }),
      ]);

      const result = await buildService(prisma).list({
        lat: CUSTOMER.lat,
        lng: CUSTOMER.lng,
        sort: 'nearest',
      });

      expect(result.map((r) => r.id)).toEqual(['located', 'unlocated']);
      expect(result[1].distanceKm).toBeNull();
    });

    it('falls back to rating order when "nearest" is asked for without coordinates', async () => {
      const prisma = buildPrismaMock();
      prisma.restaurant.findMany.mockResolvedValue([
        buildRestaurant({ id: 'worse', name: 'Worse' }),
        buildRestaurant({ id: 'better', name: 'Better' }),
      ]);
      prisma.review.groupBy.mockResolvedValue([
        ratingRow('worse', 3, 5),
        ratingRow('better', 4.9, 5),
      ]);

      const result = await buildService(prisma).list({ sort: 'nearest' });

      expect(result.map((r) => r.id)).toEqual(['better', 'worse']);
      expect(result[0].distanceKm).toBeNull();
    });

    it('searches name, cuisine, description and address', async () => {
      const prisma = buildPrismaMock();
      const service = buildService(prisma);

      await service.list({ search: '  pizza  ' });

      const [args] = prisma.restaurant.findMany.mock.calls[0] as [
        Prisma.RestaurantFindManyArgs,
      ];
      expect(args.where?.OR).toEqual([
        { name: { contains: 'pizza', mode: 'insensitive' } },
        { cuisine: { contains: 'pizza', mode: 'insensitive' } },
        { description: { contains: 'pizza', mode: 'insensitive' } },
        { address: { contains: 'pizza', mode: 'insensitive' } },
      ]);
    });

    it('filters on the delivery choice only when the visitor asked', async () => {
      const prisma = buildPrismaMock();
      const service = buildService(prisma);

      await service.list({ delivery: true });
      await service.list({ delivery: false });
      await service.list({});

      const wheres = prisma.restaurant.findMany.mock.calls.map(
        ([args]: [Prisma.RestaurantFindManyArgs]) =>
          args.where?.deliveryEnabled,
      );
      // undefined, not false, on the third call — no parameter must list
      // both kinds of restaurant, not silently hide the ones that deliver.
      expect(wheres).toEqual([true, false, undefined]);
    });

    it('reports each restaurant’s delivery choice in the summary', async () => {
      const prisma = buildPrismaMock();
      prisma.restaurant.findMany.mockResolvedValue([
        buildRestaurant({ id: 'delivers', name: 'A', deliveryEnabled: true }),
        buildRestaurant({ id: 'showcase', name: 'B' }),
      ]);

      const result = await buildService(prisma).list({});

      expect(
        Object.fromEntries(result.map((r) => [r.id, r.deliveryEnabled])),
      ).toEqual({ delivers: true, showcase: false });
    });

    it('caps the result set at the requested limit', async () => {
      const prisma = buildPrismaMock();
      prisma.restaurant.findMany.mockResolvedValue([
        buildRestaurant({ id: 'a', name: 'A' }),
        buildRestaurant({ id: 'b', name: 'B' }),
        buildRestaurant({ id: 'c', name: 'C' }),
      ]);

      const result = await buildService(prisma).list({ limit: 2 });

      expect(result).toHaveLength(2);
    });

    it('skips the rating query entirely when nothing matched', async () => {
      const prisma = buildPrismaMock();

      const result = await buildService(prisma).list({ search: 'nothing' });

      expect(result).toEqual([]);
      expect(prisma.review.groupBy).not.toHaveBeenCalled();
    });
  });

  describe('findOne', () => {
    it('returns the public profile with menu, rating and recent reviews', async () => {
      const prisma = buildPrismaMock();
      const menu = buildMenuMock();
      prisma.restaurant.findUnique.mockResolvedValue(
        buildRestaurant({ phone: '+213 555 000', cuisine: 'Pizza' }),
      );
      prisma.review.groupBy.mockResolvedValue([
        ratingRow('restaurant-1', 4.5, 2),
      ]);
      prisma.review.findMany.mockResolvedValue([
        {
          id: 'review-1',
          restaurantId: 'restaurant-1',
          orderId: 'order-1',
          customerSessionId: 'session-1',
          rating: 5,
          comment: 'Great',
          createdAt: new Date('2026-02-01'),
        },
      ]);
      menu.getMenu.mockResolvedValue([
        { id: 'cat-1', name: 'Pizza', items: [] },
      ]);

      const result = await buildService(prisma, menu).findOne('restaurant-1');

      expect(result).toMatchObject({
        id: 'restaurant-1',
        cuisine: 'Pizza',
        phone: '+213 555 000',
        rating: 4.5,
        reviewCount: 2,
      });
      expect(result.menu).toHaveLength(1);
      expect(menu.getMenu).toHaveBeenCalledWith('restaurant-1');
    });

    it('never exposes the session/order a review came from', async () => {
      const prisma = buildPrismaMock();
      prisma.restaurant.findUnique.mockResolvedValue(buildRestaurant());
      prisma.review.findMany.mockResolvedValue([
        {
          id: 'review-1',
          restaurantId: 'restaurant-1',
          orderId: 'order-1',
          customerSessionId: 'session-1',
          rating: 4,
          comment: null,
          createdAt: new Date('2026-02-01'),
        },
      ]);

      const result = await buildService(prisma).findOne('restaurant-1');

      expect(Object.keys(result.reviews[0]).sort()).toEqual([
        'comment',
        'createdAt',
        'id',
        'rating',
      ]);
    });

    it('throws NotFound for an unknown restaurant', async () => {
      const prisma = buildPrismaMock();
      prisma.restaurant.findUnique.mockResolvedValue(null);

      await expect(buildService(prisma).findOne('missing')).rejects.toThrow(
        NotFoundException,
      );
    });
  });
});
