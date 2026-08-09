import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { OrderStatus, Prisma, Review } from '@prisma/client';
import { CustomerSessionPayload } from '../customer-session/customer-session.service';
import { PrismaService } from '../database';
import { CreateReviewDto } from './dto/create-review.dto';

@Injectable()
export class ReviewsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(
    session: CustomerSessionPayload,
    orderId: string,
    dto: CreateReviewDto,
  ): Promise<Review> {
    // Scoped by customerSessionId, not id alone — "a review can only be
    // left for an order that session actually created".
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, customerSessionId: session.sessionId },
    });

    if (!order) {
      throw new NotFoundException(`Order ${orderId} not found`);
    }

    // "After order completion" — read as the order having actually been
    // paid, the only status representing a successfully completed visit
    // (Cancelled is the failure path, not completion). See schema docs.
    if (order.status !== OrderStatus.PAID) {
      throw new ConflictException(
        'You can only review an order after it has been paid',
      );
    }

    try {
      return await this.prisma.review.create({
        data: {
          restaurantId: order.restaurantId,
          orderId: order.id,
          customerSessionId: session.sessionId,
          rating: dto.rating,
          comment: dto.comment,
        },
      });
    } catch (error) {
      this.rethrowIfAlreadyReviewed(error);
    }
  }

  async findForSession(
    session: CustomerSessionPayload,
    orderId: string,
  ): Promise<Review> {
    const review = await this.prisma.review.findFirst({
      where: { orderId, customerSessionId: session.sessionId },
    });

    if (!review) {
      throw new NotFoundException(`No review found for order ${orderId}`);
    }

    return review;
  }

  findAllForRestaurant(restaurantId: string): Promise<Review[]> {
    return this.prisma.review.findMany({
      where: { restaurantId },
      orderBy: { createdAt: 'desc' },
    });
  }

  private rethrowIfAlreadyReviewed(error: unknown): never {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      throw new ConflictException('This order has already been reviewed');
    }

    throw error;
  }
}
