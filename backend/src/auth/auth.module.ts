import { Module } from '@nestjs/common';
import { MailModule } from '../mail/mail.module';
import { UsersModule } from '../users/users.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { ImpersonationTokenService } from './impersonation-token.service';
import { StaffCredentialsController } from './staff-credentials.controller';
import { SupabaseAuthStrategy } from './strategies/supabase.strategy';
import { StaffTokenVerifier } from './supabase/staff-token-verifier.service';
import { SupabaseModule } from './supabase/supabase.module';

/**
 * Staff authentication, now that Supabase Auth holds the credentials.
 *
 * Gone from here: JwtModule and PassportModule. This API no longer signs
 * ordinary session tokens, and the one token it does still sign — the
 * "sign in as" token — is handled by ImpersonationTokenService with
 * `jose`, the same library that verifies Supabase's. AuthTokensService
 * went with them: email confirmation and password-reset links are
 * issued and redeemed by Supabase.
 *
 * StaffCredentialsController sits under restaurants/:restaurantId/staff
 * alongside UsersController rather than under /auth — it is an Owner
 * administering their team, and only lives in this module because
 * everything it does needs AuthService.
 */
@Module({
  imports: [UsersModule, MailModule, SupabaseModule],
  controllers: [AuthController, StaffCredentialsController],
  providers: [
    AuthService,
    ImpersonationTokenService,
    StaffTokenVerifier,
    SupabaseAuthStrategy,
  ],
  exports: [
    AuthService,
    // Both exported for consumers outside this module that must apply
    // exactly the same token check: JwtAuthGuard (registered globally in
    // AppModule) and RealtimeGateway.
    StaffTokenVerifier,
    SupabaseAuthStrategy,
  ],
})
export class AuthModule {}
