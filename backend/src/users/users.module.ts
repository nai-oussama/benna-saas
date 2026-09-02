import { Module } from '@nestjs/common';
import { SupabaseModule } from '../auth/supabase/supabase.module';
import { SubscriptionsModule } from '../subscriptions/subscriptions.module';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

// Imports SubscriptionsModule (and not the other way round) because
// registration provisions the new restaurant's trial in the same
// transaction that creates it. Billing knows nothing about users, which
// is what keeps this a one-way dependency.
//
// SupabaseModule rather than AuthModule for the Supabase client:
// creating and removing an employee now writes to both stores, and
// AuthModule already imports *this* module, so depending on it directly
// would be circular.
@Module({
  imports: [SubscriptionsModule, SupabaseModule],
  controllers: [UsersController],
  providers: [UsersService],
  exports: [UsersService],
})
export class UsersModule {}
