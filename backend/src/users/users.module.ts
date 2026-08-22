import { Module } from '@nestjs/common';
import { SubscriptionsModule } from '../subscriptions/subscriptions.module';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

// Imports SubscriptionsModule (and not the other way round) because
// registration provisions the new restaurant's trial in the same
// transaction that creates it. Billing knows nothing about users, which
// is what keeps this a one-way dependency.
@Module({
  imports: [SubscriptionsModule],
  controllers: [UsersController],
  providers: [UsersService],
  exports: [UsersService],
})
export class UsersModule {}
