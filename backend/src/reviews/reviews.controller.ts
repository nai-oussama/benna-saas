import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import { Review } from '@prisma/client';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { assertTenantAccess } from '../common/utils/tenant.util';
import type { SafeUser } from '../users/safe-user';
import { ReviewsService } from './reviews.service';

/**
 * Staff-facing read access, nested under the owning restaurant — same
 * tenant-scoping pattern as Tables/Categories/MenuItems/Orders. Open to
 * any authenticated staff, not role-restricted like the Manager
 * Dashboard — reading customer feedback isn't a sensitive operation.
 */
@Controller('restaurants/:restaurantId/reviews')
export class ReviewsController {
  constructor(private readonly reviewsService: ReviewsService) {}

  @Get()
  findAll(
    @Param('restaurantId', ParseUUIDPipe) restaurantId: string,
    @CurrentUser() user: SafeUser,
  ): Promise<Review[]> {
    assertTenantAccess(user, restaurantId);
    return this.reviewsService.findAllForRestaurant(restaurantId);
  }
}
