import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { Throttle } from '@nestjs/throttler';
import { AllowUnverified } from '../common/decorators/allow-unverified.decorator';
import { AllowWithoutSubscription } from '../common/decorators/allow-without-subscription.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Public } from '../common/decorators/public.decorator';
import { LoginAccountThrottleGuard } from '../common/guards/login-account-throttle.guard';
import type { AuthenticatedUser } from '../users/safe-user';
import { AuthService, LoginResult, RegistrationResult } from './auth.service';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { ResendVerificationDto } from './dto/resend-verification.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { extractBearerToken } from './strategies/supabase.strategy';

// Tighter than the global default — login is unauthenticated and the
// prime target for credential-stuffing/brute-force, so it gets its own,
// stricter budget regardless of what the general API limit is set to.
const LOGIN_THROTTLE_TTL_MS = 60_000;
const LOGIN_THROTTLE_LIMIT = 5;

// Registration is unauthenticated *and* writes rows (a restaurant plus a
// user), so it gets an even tighter budget than login: signing up is a
// once-per-person action, and anything faster is abuse.
const REGISTER_THROTTLE_TTL_MS = 60 * 60_000;
const REGISTER_THROTTLE_LIMIT = 5;

// Unauthenticated and it makes us send mail to an address the caller
// chose. Two abuses to stop, not one: hammering it to find out which
// addresses have accounts, and using us to deliver mail to a stranger.
// Hence a budget well below even registration's.
const FORGOT_PASSWORD_THROTTLE_TTL_MS = 60 * 60_000;
const FORGOT_PASSWORD_THROTTLE_LIMIT = 3;

// Unauthenticated and it guesses at a secret, so it's brute-force shaped
// like login. The token is far too large to guess in any number of
// attempts, but there is no reason to hand out the attempts.
const TOKEN_THROTTLE_TTL_MS = 60_000;
const TOKEN_THROTTLE_LIMIT = 10;

// Unauthenticated, takes an arbitrary address, and sends mail to it —
// the same three properties that make forgot-password dangerous, so it
// gets the same budget rather than the laxer one it had while it was
// authenticated.
const RESEND_THROTTLE_TTL_MS = 60 * 60_000;
const RESEND_THROTTLE_LIMIT = 3;

// Authentication is never gated on billing. An Owner whose trial has
// run out has to be able to sign in — that is the only way they reach
// the page that lets them pay — and locking the door with the key inside
// is not a business model. See AllowWithoutSubscription.
@AllowWithoutSubscription()
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  // Two budgets, on two different axes. @Throttle caps requests per IP;
  // LoginAccountThrottleGuard caps guesses per *account*, which is the
  // one a distributed attacker can otherwise sidestep entirely by
  // rotating addresses. See the guard for why it is a rolling window and
  // not a lockout.
  @Public()
  @Throttle({
    default: { ttl: LOGIN_THROTTLE_TTL_MS, limit: LOGIN_THROTTLE_LIMIT },
  })
  @UseGuards(LoginAccountThrottleGuard)
  @HttpCode(HttpStatus.OK)
  @Post('login')
  async login(
    @Body() dto: LoginDto,
    @Req() request: Request,
  ): Promise<LoginResult> {
    // `request.ip` is passed for the audit line only — never for an
    // access decision. It honours TRUST_PROXY, so behind a load balancer
    // this is the caller rather than the balancer (see main.ts).
    return this.authService.login(dto.email, dto.password, request.ip);
  }

  /**
   * Creates a brand-new tenant and its first Owner. Every other staff
   * account is created from inside an existing restaurant instead — see
   * UsersController.
   *
   * 202, not 201: the caller is not being told a resource was created.
   * It genuinely may not have been (the address may already have an
   * account), and saying "accepted — go read your email" is the only
   * answer that stays true in both cases. No session comes back; the
   * account cannot be used until the emailed link is clicked.
   */
  @Public()
  @Throttle({
    default: { ttl: REGISTER_THROTTLE_TTL_MS, limit: REGISTER_THROTTLE_LIMIT },
  })
  @HttpCode(HttpStatus.ACCEPTED)
  @Post('register')
  register(@Body() dto: RegisterDto): Promise<RegistrationResult> {
    return this.authService.register(dto);
  }

  /**
   * Another copy of the verification email.
   *
   * Public, and takes the address — it has to be. An account that hasn't
   * verified has no token to authenticate with, so requiring one would
   * make the only route out of the unverified state reachable solely
   * from the state it leads to.
   *
   * That makes it forgot-password's twin, and it gets forgot-password's
   * defences: always 202, no hint whether the address exists or is
   * already verified, and a budget tight enough that it can't be used to
   * mail-bomb a stranger or to walk the user table.
   */
  @Public()
  @Throttle({
    default: { ttl: RESEND_THROTTLE_TTL_MS, limit: RESEND_THROTTLE_LIMIT },
  })
  @HttpCode(HttpStatus.ACCEPTED)
  @Post('resend-verification')
  async resendVerification(@Body() dto: ResendVerificationDto): Promise<void> {
    await this.authService.resendVerification(dto.email);
  }

  /**
   * Starts a password reset. Always 202, never 404 — the response must
   * not reveal whether the address has an account (see
   * AuthService.forgotPassword), and that includes its status code and
   * its timing being indistinguishable to a caller.
   */
  @Public()
  @Throttle({
    default: {
      ttl: FORGOT_PASSWORD_THROTTLE_TTL_MS,
      limit: FORGOT_PASSWORD_THROTTLE_LIMIT,
    },
  })
  @HttpCode(HttpStatus.ACCEPTED)
  @Post('forgot-password')
  async forgotPassword(@Body() dto: ForgotPasswordDto): Promise<void> {
    await this.authService.forgotPassword(dto.email);
  }

  /**
   * Completes a password reset, and signs the account in so somebody who
   * has just proved they hold the mailbox isn't asked to type the
   * password they set a moment ago.
   *
   * No longer @Public, and no longer takes a token. Supabase's recovery
   * link lands the browser on the frontend with a real session already
   * established; *that* session is the proof of mailbox control, and it
   * arrives here in the Authorization header like any other. There is
   * nothing left for the body to carry but the new password.
   *
   * @AllowUnverified because redeeming a recovery link is one of the two
   * ways out of the unconfirmed state — an account whose confirmation
   * mail was lost must be able to use it.
   */
  @AllowUnverified()
  @Throttle({
    default: { ttl: TOKEN_THROTTLE_TTL_MS, limit: TOKEN_THROTTLE_LIMIT },
  })
  @HttpCode(HttpStatus.OK)
  @Post('reset-password')
  resetPassword(
    @Body() dto: ResetPasswordDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<LoginResult> {
    return this.authService.resetPassword(user, dto.password);
  }

  /**
   * Signs the caller out of every session on this account.
   *
   * 204: there is nothing useful to return, and the caller's own token
   * stops working the moment this succeeds.
   *
   * @AllowUnverified because signing out must never be gated on the
   * account being in good standing — an account stuck behind
   * verification, or one the holder now suspects is compromised, is
   * exactly the one that most needs to be able to end its sessions.
   * Class-level @AllowWithoutSubscription covers the billing gate for
   * the same reason.
   */
  @AllowUnverified()
  @HttpCode(HttpStatus.NO_CONTENT)
  @Post('logout')
  async logout(
    @CurrentUser() user: AuthenticatedUser,
    @Req() request: Request,
  ): Promise<void> {
    // Read back off the request so Supabase can be told to drop the
    // refresh token too — the guard verified this exact string a moment
    // ago, so there is nothing further to check.
    await this.authService.logout(
      user,
      extractBearerToken(request.headers.authorization),
      request.ip,
    );
  }

  // Lets a client (the frontend, or a manual smoke test) confirm a token
  // is valid and see who it belongs to — also the simplest possible proof
  // that JwtAuthGuard + JwtStrategy are wired correctly end-to-end.
  //
  // Returns AuthenticatedUser rather than SafeUser so the dashboard can
  // see it is running inside an Owner's "sign in as" session and say so.
  //
  // @AllowUnverified because this is the route that *reports* the
  // problem: a client holding a token that predates mandatory
  // verification needs to be able to read emailVerifiedAt back and say
  // why it's stuck, rather than getting the same opaque 403 here as
  // everywhere else. It discloses nothing beyond what the token already
  // proves, and grants access to nothing.
  @AllowUnverified()
  @Get('me')
  me(@CurrentUser() user: AuthenticatedUser): AuthenticatedUser {
    return user;
  }
}
