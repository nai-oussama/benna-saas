import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Public } from '../common/decorators/public.decorator';
import type { SafeUser } from '../users/safe-user';
import { AuthService, LoginResult } from './auth.service';
import { LoginDto } from './dto/login.dto';

// Tighter than the global default — login is unauthenticated and the
// prime target for credential-stuffing/brute-force, so it gets its own,
// stricter budget regardless of what the general API limit is set to.
const LOGIN_THROTTLE_TTL_MS = 60_000;
const LOGIN_THROTTLE_LIMIT = 5;

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Throttle({
    default: { ttl: LOGIN_THROTTLE_TTL_MS, limit: LOGIN_THROTTLE_LIMIT },
  })
  @HttpCode(HttpStatus.OK)
  @Post('login')
  async login(@Body() dto: LoginDto): Promise<LoginResult> {
    const user = await this.authService.validateUser(dto.email, dto.password);
    return this.authService.login(user);
  }

  // Lets a client (the frontend, or a manual smoke test) confirm a token
  // is valid and see who it belongs to — also the simplest possible proof
  // that JwtAuthGuard + JwtStrategy are wired correctly end-to-end.
  @Get('me')
  me(@CurrentUser() user: SafeUser): SafeUser {
    return user;
  }
}
