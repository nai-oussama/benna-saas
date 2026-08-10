import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Review } from '@prisma/client';
import { Throttle } from '@nestjs/throttler';
import { CurrentCustomerSession } from '../common/decorators/current-customer-session.decorator';
import { Public } from '../common/decorators/public.decorator';
import { CustomerSessionGuard } from '../common/guards/customer-session.guard';
import type { CustomerSessionPayload } from '../customer-session/customer-session.service';
import { CreateReviewDto } from './dto/create-review.dto';
import { ReviewsService } from './reviews.service';

// Stricter than the global default — a diner leaves at most one review
// per order (enforced by the unique constraint in ReviewsService), so
// there's no legitimate reason for a burst of these.
const REVIEW_CREATE_THROTTLE_TTL_MS = 60_000;
const REVIEW_CREATE_THROTTLE_LIMIT = 10;

/**
 * Customer-facing review creation/view, nested under the order it's
 * for — "tied to the customer session that placed the order". Ownership
 * and the "after order completion" (Paid) rule are enforced in
 * ReviewsService, not here.
 */
@Controller('orders/:orderId/review')
@Public()
@UseGuards(CustomerSessionGuard)
export class CustomerReviewsController {
  constructor(private readonly reviewsService: ReviewsService) {}

  @Throttle({
    default: {
      ttl: REVIEW_CREATE_THROTTLE_TTL_MS,
      limit: REVIEW_CREATE_THROTTLE_LIMIT,
    },
  })
  @Post()
  @HttpCode(HttpStatus.CREATED)
  create(
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @CurrentCustomerSession() session: CustomerSessionPayload,
    @Body() dto: CreateReviewDto,
  ): Promise<Review> {
    return this.reviewsService.create(session, orderId, dto);
  }

  @Get()
  findMine(
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @CurrentCustomerSession() session: CustomerSessionPayload,
  ): Promise<Review> {
    return this.reviewsService.findForSession(session, orderId);
  }
}
