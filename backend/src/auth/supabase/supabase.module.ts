import { Module } from '@nestjs/common';
import { AccountProvisioningService } from '../account-provisioning.service';
import { SupabaseAdminService } from './supabase-admin.service';

/**
 * The Supabase Auth boundary, in a module of its own.
 *
 * Its own module rather than part of AuthModule because *two* modules
 * need it and putting it in either one would make them circular:
 * AuthModule owns sign-in and registration, UsersModule owns creating
 * and removing employee accounts, and both now write to Supabase as
 * well as Postgres. AuthModule already imports UsersModule, so the
 * dependency cannot go the other way.
 *
 * Deliberately narrow. Nothing here knows what a restaurant or a role
 * is — it creates identities, sets passwords and ends sessions, and
 * every decision about *whether* to is made by the caller.
 */
@Module({
  providers: [SupabaseAdminService, AccountProvisioningService],
  exports: [SupabaseAdminService, AccountProvisioningService],
})
export class SupabaseModule {}
