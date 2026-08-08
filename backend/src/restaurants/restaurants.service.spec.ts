import { NotFoundException } from '@nestjs/common';
import { Restaurant } from '@prisma/client';
import { PrismaService } from '../database';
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
    createdAt: new Date('2026-01-01'),
    updatedAt: new Date('2026-01-01'),
    ...overrides,
  };
}

function buildPrismaMock() {
  return {
    restaurant: {
      create: jest.fn(),
      findMany: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
  };
}

describe('RestaurantsService', () => {
  it('creates a restaurant', async () => {
    const prisma = buildPrismaMock();
    const restaurant = buildRestaurant();
    prisma.restaurant.create.mockResolvedValue(restaurant);
    const service = new RestaurantsService(prisma as unknown as PrismaService);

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
    const service = new RestaurantsService(prisma as unknown as PrismaService);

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
      );

      await service.remove('restaurant-1');

      expect(prisma.restaurant.delete).toHaveBeenCalledWith({
        where: { id: 'restaurant-1' },
      });
    });
  });
});
