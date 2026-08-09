import { Module } from '@nestjs/common';
import { CustomerSessionModule } from '../customer-session/customer-session.module';
import { CustomerReviewsController } from './customer-reviews.controller';
import { ReviewsController } from './reviews.controller';
import { ReviewsService } from './reviews.service';

@Module({
  imports: [CustomerSessionModule],
  controllers: [ReviewsController, CustomerReviewsController],
  providers: [ReviewsService],
})
export class ReviewsModule {}
