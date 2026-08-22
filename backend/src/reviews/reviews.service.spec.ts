import { ConflictException, NotFoundException } from '@nestjs/common';
import { Order, OrderStatus, OrderType, Prisma, Review } from '@prisma/client';
import { PrismaService } from '../database';
import { ReviewsService } from './reviews.service';

const RESTAURANT_ID = 'restaurant-1';
const SESSION_ID = 'session-1';
const ORDER_ID = 'order-1';

function buildOrder(overrides: Partial<Order> = {}): Order {
  return {
    id: ORDER_ID,
    restaurantId: RESTAURANT_ID,
    tableId: 'table-1',
    customerSessionId: SESSION_ID,
    type: OrderType.DINE_IN,
    customerName: null,
    customerPhone: null,
    deliveryAddress: null,
    status: OrderStatus.PAID,
    total: new Prisma.Decimal('20.00'),
    servedById: null,
    servedAt: null,
    createdAt: new Date('2026-01-01'),
    updatedAt: new Date('2026-01-01'),
    ...overrides,
  };
}

function buildReview(overrides: Partial<Review> = {}): Review {
  return {
    id: 'review-1',
    restaurantId: RESTAURANT_ID,
    orderId: ORDER_ID,
    customerSessionId: SESSION_ID,
    rating: 5,
    comment: 'Great!',
    createdAt: new Date('2026-01-01'),
    ...overrides,
  };
}

function buildPrismaMock() {
  return {
    order: { findFirst: jest.fn() },
    review: {
      create: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn(),
    },
  };
}

function buildDuplicateError(): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
    code: 'P2002',
    clientVersion: '7.9.1',
  });
}

const session = {
  sessionId: SESSION_ID,
  restaurantId: RESTAURANT_ID,
  tableId: 't1',
  qrToken: 'qr-token-1',
};

describe('ReviewsService', () => {
  describe('create', () => {
    it("throws NotFoundException for an order the session didn't create", async () => {
      const prisma = buildPrismaMock();
      prisma.order.findFirst.mockResolvedValue(null);
      const service = new ReviewsService(prisma as unknown as PrismaService);

      await expect(
        service.create(session, ORDER_ID, { rating: 5 }),
      ).rejects.toThrow(NotFoundException);
      expect(prisma.review.create).not.toHaveBeenCalled();
    });

    it('rejects reviewing an order that has not been paid yet', async () => {
      const prisma = buildPrismaMock();
      prisma.order.findFirst.mockResolvedValue(
        buildOrder({ status: OrderStatus.SERVED }),
      );
      const service = new ReviewsService(prisma as unknown as PrismaService);

      await expect(
        service.create(session, ORDER_ID, { rating: 5 }),
      ).rejects.toThrow(ConflictException);
      expect(prisma.review.create).not.toHaveBeenCalled();
    });

    it('creates a review for a paid order owned by this session', async () => {
      const prisma = buildPrismaMock();
      prisma.order.findFirst.mockResolvedValue(buildOrder());
      prisma.review.create.mockResolvedValue(buildReview());
      const service = new ReviewsService(prisma as unknown as PrismaService);

      await service.create(session, ORDER_ID, { rating: 5, comment: 'Great!' });

      expect(prisma.review.create).toHaveBeenCalledWith({
        data: {
          restaurantId: RESTAURANT_ID,
          orderId: ORDER_ID,
          customerSessionId: SESSION_ID,
          rating: 5,
          comment: 'Great!',
        },
      });
    });

    it('maps a duplicate review (already reviewed) to ConflictException', async () => {
      const prisma = buildPrismaMock();
      prisma.order.findFirst.mockResolvedValue(buildOrder());
      prisma.review.create.mockRejectedValue(buildDuplicateError());
      const service = new ReviewsService(prisma as unknown as PrismaService);

      await expect(
        service.create(session, ORDER_ID, { rating: 3 }),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('findForSession', () => {
    it('throws NotFoundException when no review exists for this session/order', async () => {
      const prisma = buildPrismaMock();
      prisma.review.findFirst.mockResolvedValue(null);
      const service = new ReviewsService(prisma as unknown as PrismaService);

      await expect(service.findForSession(session, ORDER_ID)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('returns the review scoped to this session and order', async () => {
      const prisma = buildPrismaMock();
      const review = buildReview();
      prisma.review.findFirst.mockResolvedValue(review);
      const service = new ReviewsService(prisma as unknown as PrismaService);

      await expect(service.findForSession(session, ORDER_ID)).resolves.toEqual(
        review,
      );
      expect(prisma.review.findFirst).toHaveBeenCalledWith({
        where: { orderId: ORDER_ID, customerSessionId: SESSION_ID },
      });
    });
  });

  it('findAllForRestaurant lists reviews scoped to the restaurant, most recent first', async () => {
    const prisma = buildPrismaMock();
    prisma.review.findMany.mockResolvedValue([]);
    const service = new ReviewsService(prisma as unknown as PrismaService);

    await service.findAllForRestaurant(RESTAURANT_ID);

    expect(prisma.review.findMany).toHaveBeenCalledWith({
      where: { restaurantId: RESTAURANT_ID },
      orderBy: { createdAt: 'desc' },
    });
  });
});
