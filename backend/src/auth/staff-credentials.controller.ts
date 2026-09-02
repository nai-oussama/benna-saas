import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { StaffRole } from '@prisma/client';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { assertTenantAccess } from '../common/utils/tenant.util';
import type { AuthenticatedUser, SafeUser } from '../users/safe-user';
import { toSafeUser } from '../users/safe-user';
import { UsersService } from '../users/users.service';
import { AuthService, LoginResult } from './auth.service';
import { SetStaffPasswordDto } from './dto/set-staff-password.dto';

// Resetting or replacing an employee's password is the employer's call,
// not the platform's: SYSTEM_ADMIN can see that these accounts exist
// (UsersController) and can do nothing to them. A restaurant's staff
// credentials are the Owner's, and the Manager's for the floor roles
// where the Owner has delegated that.
const MANAGE_STAFF_ROLES = [StaffRole.MANAGER, StaffRole.OWNER] as const;

// Borrowing an identity is the sharpest thing in this file, so it stays
// with the one role that owns the restaurant outright. A Manager may
// reset a Server's password (they already hire and fire them) but may not
// become one — being seen to act as a named employee is a different power
// from restoring their access.
//
// SYSTEM_ADMIN is excluded for a stronger reason: "sign in as" would hand
// the platform every power we have just taken away from it. An admin who
// cannot reset a password but can become the account has not been
// restricted at all.
const IMPERSONATE_ROLES = [StaffRole.OWNER] as const;

// Each of these mails a real person, so they get a budget of their own —
// generous enough for an Owner working down a list of staff on their
// first day, tight enough that the button can't be used as a mailer.
const STAFF_RESET_THROTTLE_TTL_MS = 60 * 60_000;
const STAFF_RESET_THROTTLE_LIMIT = 20;

/** What the Owner's screen needs back after asking us to mail a link. */
export interface StaffPasswordResetResult {
  /** Where it went, echoed so the Owner can check it's the address they
   * expected before telling the employee to look for it. */
  email: string;
  /**
   * False when the provider rejected the message or no API key is
   * configured. The reset link is valid either way — this is the
   * difference between "tell them to check their inbox" and "read the
   * link out of the server log", and the Owner is entitled to know which
   * one they're in. Unlike the public forgot-password route, there is no
   * enumeration risk in saying so: the caller already knows the account
   * exists, they are looking at it.
   */
  emailed: boolean;
}

/**
 * An Owner's authority over the other accounts in their own restaurant:
 * mail one a reset link, set one's password outright, or open a session
 * as one.
 *
 * Every route is restricted to the restaurant's own people. A platform
 * SYSTEM_ADMIN reaches none of them — it can read the staff list and
 * nothing more (see UsersController).
 *
 * Lives in AuthModule rather than alongside UsersController, which owns
 * the rest of `restaurants/:restaurantId/staff`, because everything here
 * needs AuthService — and AuthModule already imports UsersModule, so
 * putting it the other way round would make the two modules circular.
 *
 * Every route re-derives its target through
 * UsersService.findByIdInRestaurant + assertTenantAccess, so a staff id
 * from another restaurant is a 404 rather than a 403 — see tenant.util.
 * Who may act on whom is UsersService.assertCanManageRole, the same rule
 * that governs creating and deleting these accounts: Owners reach
 * Managers, Servers and Kitchen Staff; Managers reach only the floor
 * roles; nobody reaches an Owner or a System Admin this way. An Owner
 * who has lost their own password uses the public forgot-password route,
 * like anyone else.
 */
@Controller('restaurants/:restaurantId/staff/:id')
export class StaffCredentialsController {
  constructor(
    private readonly authService: AuthService,
    private readonly usersService: UsersService,
  ) {}

  /**
   * Mails the employee a reset link. The Owner is named in it, so the
   * recipient can tell this apart from an attacker starting a reset.
   */
  @Roles(...MANAGE_STAFF_ROLES)
  @Throttle({
    default: {
      ttl: STAFF_RESET_THROTTLE_TTL_MS,
      limit: STAFF_RESET_THROTTLE_LIMIT,
    },
  })
  @HttpCode(HttpStatus.ACCEPTED)
  @Post('password-reset-email')
  async sendPasswordReset(
    @Param('restaurantId', ParseUUIDPipe) restaurantId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<StaffPasswordResetResult> {
    const target = await this.resolveTarget(actor, restaurantId, id);

    // The Owner's name is no longer passed: Supabase owns the reset
    // email template now and has no slot for "requested by". The
    // recipient loses that reassurance — see the migration notes.
    const emailed = await this.authService.sendPasswordResetEmail(target);

    return { email: target.email, emailed };
  }

  /**
   * Sets the password directly — the in-person case, where the Owner
   * hands over a new one rather than waiting on an inbox. This is also
   * the only path that works for a staff account whose email address was
   * mistyped or never existed.
   *
   * Takes effect immediately and signs out whoever was using the old
   * password (see UsersService.setPassword).
   */
  @Roles(...MANAGE_STAFF_ROLES)
  @Patch('password')
  async setPassword(
    @Param('restaurantId', ParseUUIDPipe) restaurantId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetStaffPasswordDto,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<SafeUser> {
    const target = await this.resolveTarget(actor, restaurantId, id);

    return this.authService.setStaffPassword(target.id, dto.password);
  }

  /**
   * "Sign in as" — a token for the employee's account, without their
   * password. Short-lived, and it carries their role and nothing more,
   * so the Owner genuinely drops to that role's permissions while using
   * it (see AuthService.impersonate).
   */
  @Roles(...IMPERSONATE_ROLES)
  @HttpCode(HttpStatus.OK)
  @Post('impersonate')
  async impersonate(
    @Param('restaurantId', ParseUUIDPipe) restaurantId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<LoginResult> {
    const target = await this.resolveTarget(actor, restaurantId, id);

    return this.authService.impersonate(actor, toSafeUser(target));
  }

  /**
   * The three checks every route here shares, in the order that leaks
   * least: is this the caller's own restaurant, does the account exist
   * inside it, and may the caller act on that role.
   */
  private async resolveTarget(
    actor: SafeUser,
    restaurantId: string,
    id: string,
  ) {
    assertTenantAccess(actor, restaurantId);

    const target = await this.usersService.findByIdInRestaurant(
      restaurantId,
      id,
    );

    if (!target) {
      throw new NotFoundException(`Staff user ${id} not found`);
    }

    this.usersService.assertCanManageRole(actor, target.role);

    return target;
  }
}
