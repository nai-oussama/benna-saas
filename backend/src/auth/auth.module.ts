import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { AppConfig } from '../config/configuration';
import { MailModule } from '../mail/mail.module';
import { UsersModule } from '../users/users.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { AuthTokensService } from './auth-tokens.service';
import { StaffCredentialsController } from './staff-credentials.controller';
import { JwtStrategy } from './strategies/jwt.strategy';

@Module({
  imports: [
    UsersModule,
    MailModule,
    PassportModule,
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService<AppConfig, true>) => ({
        secret: configService.get('jwt.secret', { infer: true }),
        signOptions: {
          expiresIn: configService.get('jwt.expiresIn', { infer: true }),
        },
      }),
    }),
  ],
  // StaffCredentialsController sits under restaurants/:restaurantId/staff
  // alongside UsersController rather than under /auth — it's an Owner
  // administering their team, and only lives in this module because
  // everything it does needs AuthService (see the controller's comment).
  controllers: [AuthController, StaffCredentialsController],
  providers: [AuthService, AuthTokensService, JwtStrategy],
  exports: [AuthService],
})
export class AuthModule {}
