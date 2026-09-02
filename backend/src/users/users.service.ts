import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, StaffRole, User } from '@prisma/client';
import { PrismaService } from '../database';
import { AccountProvisioningService } from '../auth/account-provisioning.service';
import { SupabaseAdminService } from '../auth/supabase/supabase-admin.service';
import { SubscriptionsService } from '../subscriptions/subscriptions.service';
import { CreateStaffUserDto } from './dto/create-staff-user.dto';
import { SafeUser, toSafeUser } from './safe-user';
import { isMultiSeatRole, roleSlotFor, STAFF_ROLE_LABELS } from './staff-roles';

/**
 * What registration needs from the caller. Declared here rather than
 * importing AuthModule's RegisterDto so the dependency only ever points
 * auth -> users; the DTO satisfies this shape structurally.
 */
export interface RegisterRestaurantOwnerInput {
  restaurantName: string;
  /** The restaurant's contact number. Required at registration because
   * it is the business-identity signal the free trial is claimed
   * against — see RegisterDto and business-identity.util.ts. */
  restaurantPhone: string;
  restaurantAddress?: string;
  currency?: string;
  name: string;
  email: string;
  password: string;
}

const DEFAULT_CURRENCY = 'USD';

// Prisma's code for "unique constraint failed". Two constraints on User
// can raise it — the email column, and the (restaurantId, roleSlot) pair
// that caps a restaurant at one account per single-seat role — so the
// handlers below read error.meta.target to tell them apart.
const UNIQUE_VIOLATION = 'P2002';

// The index behind "one account per single-seat role per restaurant" (see
// schema.prisma). Depending on the driver, Prisma reports either the
// offending column list or the constraint name in meta.target.
const ROLE_TAKEN_FIELDS = ['restaurantId', 'roleSlot'];
const ROLE_TAKEN_CONSTRAINT = 'users_restaurantId_roleSlot_key';

// Roles reachable through employee management at all — Owners come from
// registration and System Admins are provisioned out-of-band, so neither
// can be created or deleted here no matter who is asking.
const MANAGEABLE_ROLES: StaffRole[] = [
  StaffRole.MANAGER,
  StaffRole.SERVER,
  StaffRole.KITCHEN_STAFF,
];

// The subset a Manager may touch: the floor roles they supervise, never
// another Manager.
const MANAGER_MANAGEABLE_ROLES: StaffRole[] = [
  StaffRole.SERVER,
  StaffRole.KITCHEN_STAFF,
];

/**
 * Raised by registerRestaurantOwner when the address already has an
 * account.
 *
 * Deliberately *not* an HttpException. Everything else in this file
 * throws something Nest will render straight to the client, which is
 * exactly the wrong reflex here: self-service registration is reachable
 * by anyone, so a response that distinguishes "created" from "already
 * taken" is a user-enumeration oracle. Making the failure a plain
 * domain error forces the caller to decide what to say, and the only
 * caller answers identically either way (see AuthService.register).
 */
export class EmailAlreadyRegisteredError extends Error {
  constructor(readonly email: string) {
    super(`${email} is already registered`);
    this.name = 'EmailAlreadyRegisteredError';
  }
}

function roleTakenMessage(role: StaffRole): string {
  return `This restaurant already has a ${STAFF_ROLE_LABELS[role]} account. Remove it before creating another.`;
}

/** Whether `error` is Prisma's "unique constraint failed", any column. */
function isUniqueViolation(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === UNIQUE_VIOLATION
  );
}

function isRoleTakenViolation(
  error: Prisma.PrismaClientKnownRequestError,
): boolean {
  const target: unknown = error.meta?.target;

  if (Array.isArray(target)) {
    return ROLE_TAKEN_FIELDS.every((field) => target.includes(field));
  }

  return typeof target === 'string' && target === ROLE_TAKEN_CONSTRAINT;
}

/**
 * Staff accounts: the lookups AuthModule needs to authenticate, plus
 * employee management (the Manager/Owner "Manage employees" permission)
 * and the tenant+Owner pair created by self-service registration.
 *
 * A restaurant holds at most one account per single-seat role — see
 * assertRoleUnfilled. SERVER is the exception: a restaurant employs a
 * whole floor of them and each signs in as themselves, so servers are
 * uncapped (see staff-roles.ts).
 */
@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly subscriptions: SubscriptionsService,
    private readonly supabase: SupabaseAdminService,
    private readonly provisioning: AccountProvisioningService,
  ) {}

  findByEmail(email: string): Promise<User | null> {
    return this.prisma.user.findUnique({ where: { email } });
  }

  findById(id: string): Promise<User | null> {
    return this.prisma.user.findUnique({ where: { id } });
  }

  /**
   * A staff member, but only if they belong to the given restaurant.
   * Existence and tenancy are one check on purpose, so an id belonging
   * to another restaurant is indistinguishable from one that doesn't
   * exist — the same non-disclosure rule as assertTenantAccess.
   */
  findByIdInRestaurant(restaurantId: string, id: string): Promise<User | null> {
    return this.prisma.user.findFirst({ where: { id, restaurantId } });
  }

  async findAllByRestaurant(restaurantId: string): Promise<SafeUser[]> {
    const users = await this.prisma.user.findMany({
      where: { restaurantId },
      orderBy: { createdAt: 'asc' },
    });

    return users.map(toSafeUser);
  }

  /**
   * The Postgres half of self-service sign-up: the restaurant, its
   * Owner, and the trial, in a single transaction. An Owner with no
   * restaurant can't reach anything useful and a restaurant with no
   * Owner is unreachable, so a half-applied signup would leave orphaned
   * rows either way.
   *
   * `authUserId` is the Supabase identity created a moment earlier, and
   * becomes this row's primary key. The pairing of the two writes — and
   * undoing the identity if this transaction fails — belongs to
   * AccountProvisioningService.withAuthUser, which is the only thing
   * that should call this.
   *
   * The new Owner is left unverified (emailVerifiedAt stays null).
   * Supabase will not open a session for an unconfirmed address, and
   * EmailVerifiedGuard is the backstop behind that.
   *
   * A taken email raises EmailAlreadyRegisteredError rather than an
   * HttpException, because the caller must *not* turn it into a distinct
   * response: this is the one endpoint a stranger can use to ask "does
   * this address have an account?". AuthService.register decides what to
   * say, and says the same thing either way.
   */
  async registerRestaurantOwner(
    dto: RegisterRestaurantOwnerInput,
    authUserId: string,
  ): Promise<SafeUser> {
    try {
      const owner = await this.prisma.$transaction(async (tx) => {
        const restaurant = await tx.restaurant.create({
          data: {
            name: dto.restaurantName,
            phone: dto.restaurantPhone,
            address: dto.restaurantAddress,
            currency: dto.currency ?? DEFAULT_CURRENCY,
          },
        });

        const user = await tx.user.create({
          data: {
            id: authUserId,
            restaurantId: restaurant.id,
            email: dto.email,
            name: dto.name,
            role: StaffRole.OWNER,
            roleSlot: roleSlotFor(StaffRole.OWNER),
          },
        });

        // Third write in the same transaction, for the same reason the
        // first two are together: SubscriptionGuard is fail-closed, so a
        // restaurant that existed without a subscription row would be
        // locked out of every paid feature it just signed up for. The
        // trial is granted here or the whole signup rolls back.
        //
        // Whether it *is* a trial is not decided here — provision()
        // checks this business against the trial history and creates an
        // already-expired subscription if the 15 days have been used
        // before (see SubscriptionsService.provision). Either way the
        // account is created and can sign in; the difference is whether
        // it can serve customers before paying.
        await this.subscriptions.provision(tx, {
          restaurantId: restaurant.id,
          restaurantName: restaurant.name,
          phone: restaurant.phone,
          address: restaurant.address,
          ownerEmail: user.email,
        });

        return user;
      });

      return toSafeUser(owner);
    } catch (error) {
      // Any unique violation in that transaction is the email, and the
      // column doesn't need identifying to know it. User has exactly two
      // unique constraints — `email`, and the (restaurantId, roleSlot)
      // pair — and the second cannot collide here because the restaurant
      // was created three lines earlier and has no other rows. Restaurant
      // itself has no unique columns at all.
      //
      // Worth stating rather than reading meta.target, which reports the
      // column list on some drivers and the constraint name on others.
      if (isUniqueViolation(error)) {
        throw new EmailAlreadyRegisteredError(dto.email);
      }

      throw error instanceof Error ? error : new Error(String(error));
    }
  }

  /**
   * The Postgres half of creating an employee account. Same contract as
   * registerRestaurantOwner: `authUserId` is the Supabase identity, and
   * the caller (AccountProvisioningService.withAuthUser) undoes it if
   * this throws.
   *
   * That compensation matters more here than it looks. The role-slot
   * collision below — "this restaurant already has a Manager" — is a
   * *normal* outcome that two Owners clicking at once can produce, and
   * without the wrapper the losing request would 409 correctly while
   * leaving a Supabase identity holding that email address forever.
   */
  async createStaffUser(
    restaurantId: string,
    dto: CreateStaffUserDto,
  ): Promise<SafeUser> {
    const restaurant = await this.prisma.restaurant.findUnique({
      where: { id: restaurantId },
      select: { id: true },
    });

    if (!restaurant) {
      throw new NotFoundException(`Restaurant ${restaurantId} not found`);
    }

    // Checked before the identity is created, so the common "this
    // restaurant already has a Manager" case never reaches Supabase at
    // all. The index behind assertRoleUnfilled is still what actually
    // guarantees it under concurrency, and the loser of that race is
    // caught below — with its identity cleaned up by withAuthUser.
    await this.assertRoleUnfilled(restaurantId, dto.role);

    return this.provisioning.withAuthUser(
      {
        email: dto.email,
        password: dto.password,
        // Confirmed outright, and no mail sent — see the comment on
        // emailVerifiedAt below for why this account must not depend on
        // a reachable inbox.
        emailConfirm: true,
      },
      (authUserId) => this.insertStaffUser(restaurantId, dto, authUserId),
    );
  }

  private async insertStaffUser(
    restaurantId: string,
    dto: CreateStaffUserDto,
    authUserId: string,
  ): Promise<SafeUser> {
    try {
      const user = await this.prisma.user.create({
        data: {
          id: authUserId,
          restaurantId,
          email: dto.email,
          name: dto.name,
          role: dto.role,
          roleSlot: roleSlotFor(dto.role),
          // Stamped confirmed on creation, unlike a self-service Owner,
          // and the Supabase identity is created with `email_confirm:
          // true` to match. The gate exists to stop a stranger conjuring
          // a tenant out of an address they don't own; nobody reaches
          // this method without an authenticated Owner or Manager of
          // *this* restaurant already having decided the account should
          // exist, so there is no stranger to stop. Requiring a click
          // here would instead strand the accounts most likely to be
          // pointed at a shared or placeholder mailbox — the single
          // Kitchen Staff and Manager logins a whole shift signs into
          // (see staff-roles.ts) — with no way in, since the Owner sets
          // their password by hand rather than mailing them anything.
          emailVerifiedAt: new Date(),
        },
      });

      return toSafeUser(user);
    } catch (error) {
      throw this.translateUniqueViolation(error, dto.email, dto.role);
    }
  }

  /**
   * Replaces a password, wherever the authority to do so came from — a
   * redeemed reset link, or an Owner setting one for an employee.
   *
   * Three writes, and all three are load-bearing:
   *
   *   1. Supabase gets the new password, because that is where
   *      credentials live now.
   *   2. Every session is revoked, so the refresh token belonging to
   *      whoever was signed in with the *old* password cannot mint a
   *      fresh access token afterwards.
   *   3. `passwordChangedAt` is stamped, which rejects the access token
   *      already in their hands — Supabase cannot revoke that one, and
   *      it stays valid until its own `exp`.
   *
   * Drop (2) and a reset stops evicting anybody after the first token
   * expiry. Drop (3) and it fails to evict them for up to an hour.
   * Between them they are what makes "reset the password" mean
   * something, which is usually the entire point of doing it.
   *
   * Ordered so that a failure part-way leaves the account *more*
   * locked down rather than less: the password changes first, so even
   * if revocation then fails the old password no longer works.
   */
  async setPassword(id: string, newPassword: string): Promise<SafeUser> {
    await this.supabase.updatePassword(id, newPassword);
    await this.supabase.revokeAllSessions(id);

    const user = await this.prisma.user.update({
      where: { id },
      data: { passwordChangedAt: new Date() },
    });

    return toSafeUser(user);
  }

  /**
   * Signs every live session for this account out.
   *
   * Both halves, for the reasons set out on setPassword above: kill the
   * Supabase sessions so nothing can be refreshed, and stamp the cutoff
   * so the access token already issued is refused on its next request —
   * over REST and over the WebSocket alike.
   *
   * The stamp goes last and is the load-bearing half: it is
   * transactional, and it is what the request path actually consults.
   * Revocation is the half that stops renewal, and a failure there
   * leaves the caller no worse off than a sign-out that only cleared
   * their browser.
   *
   * Deliberately account-wide rather than per-session. "Sign me out"
   * from a device someone may have just walked off with is far better
   * served by ending all of them than by ending the one the thief is
   * not holding.
   */
  async revokeSessions(id: string): Promise<void> {
    await this.supabase.revokeAllSessions(id);

    await this.prisma.user.update({
      where: { id },
      data: { sessionsRevokedAt: new Date() },
    });
  }

  /**
   * Marks the address proven. Idempotent by design — a second click on
   * the same verification link is a no-op rather than an error, and
   * re-stamping the date would misreport when the address was actually
   * confirmed.
   */
  async markEmailVerified(id: string): Promise<SafeUser> {
    // Conditional on the column still being null, so an account verified
    // long ago keeps its original date instead of being restamped by a
    // later reset link (which also proves the address — see
    // AuthService.resetPassword).
    await this.prisma.user.updateMany({
      where: { id, emailVerifiedAt: null },
      data: { emailVerifiedAt: new Date() },
    });

    const user = await this.prisma.user.findUniqueOrThrow({ where: { id } });

    return toSafeUser(user);
  }

  /**
   * Removes an employee account from both stores.
   *
   * The Supabase identity has to go too. `auth.users.email` is unique
   * across the whole project, so leaving it behind would keep the
   * address permanently taken: a restaurant that fires a server and
   * later rehires them — or simply mistypes an address and deletes the
   * account to fix it — could never reuse that email again, and the
   * error they would get is "already registered" for an account nobody
   * can see.
   *
   * Postgres first, Supabase second, for the same reason as
   * AccountProvisioningService.reclaimEmail: if the Postgres delete
   * fails nothing has changed, and if the Supabase delete fails what is
   * left is an identity with no row here — which cannot authenticate,
   * and which the next registration for that address reclaims.
   */
  async removeStaffUser(restaurantId: string, id: string): Promise<SafeUser> {
    const user = await this.prisma.user.findUnique({ where: { id } });

    // Scoped by restaurantId in the same check as existence, so a staff
    // id from another tenant is indistinguishable from a missing one.
    if (!user || user.restaurantId !== restaurantId) {
      throw new NotFoundException(`Staff user ${id} not found`);
    }

    await this.prisma.user.delete({ where: { id } });
    await this.supabase.deleteUser(id);

    return toSafeUser(user);
  }

  /**
   * Who may create/remove whom. Managers hold "Manage employees" but only
   * over the floor roles they supervise — Kitchen Staff and Servers.
   * Letting a Manager mint peers (or delete one) would make the role
   * self-propagating. Owner and System Admin accounts are never touched
   * through employee management at all.
   */
  assertCanManageRole(actor: SafeUser, targetRole: StaffRole): void {
    if (!MANAGEABLE_ROLES.includes(targetRole)) {
      throw new ForbiddenException(
        'Only Manager, Server and Kitchen Staff accounts can be managed here',
      );
    }

    // A platform administrator may read a restaurant's staff list and
    // nothing else — creating, deleting, resetting a password and
    // signing in as an employee all belong to the restaurant (see
    // UsersController's MANAGE_STAFF_ROLES for why).
    //
    // The routes already exclude the role, so this is a backstop rather
    // than the mechanism: "no route lets an admin in" is an argument that
    // has to be re-made every time somebody adds a route, and this is a
    // fact that holds regardless.
    if (actor.role === StaffRole.SYSTEM_ADMIN) {
      throw new ForbiddenException(
        'Platform administrators can view staff accounts but not change them. Ask the restaurant owner.',
      );
    }

    if (
      actor.role === StaffRole.MANAGER &&
      !MANAGER_MANAGEABLE_ROLES.includes(targetRole)
    ) {
      throw new ForbiddenException(
        'Managers can only manage Server and Kitchen Staff accounts',
      );
    }
  }

  /**
   * One account per single-seat role, per restaurant — a restaurant gets
   * a single Owner, Manager and Kitchen Staff login, each shared by
   * whoever is on shift. The unique index in schema.prisma is what
   * actually guarantees it (two simultaneous creates would both pass this
   * read); checking first is what turns the common case into a message
   * that names the role rather than a bare constraint violation.
   *
   * Servers are exempt and return early: a restaurant hires as many as it
   * has floor to cover, and each one needs their own login for
   * Order.servedById to identify anybody.
   */
  private async assertRoleUnfilled(
    restaurantId: string,
    role: StaffRole,
  ): Promise<void> {
    if (isMultiSeatRole(role)) {
      return;
    }

    const existing = await this.prisma.user.findFirst({
      where: { restaurantId, role },
      select: { id: true },
    });

    if (existing) {
      throw new ConflictException(roleTakenMessage(role));
    }
  }

  private translateUniqueViolation(
    error: unknown,
    email: string,
    role?: StaffRole,
  ): Error {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === UNIQUE_VIOLATION
    ) {
      // Losing the race against a concurrent create for the same role
      // lands here instead of in assertRoleUnfilled — same rule, same
      // message, just enforced by the index rather than the read.
      if (role && isRoleTakenViolation(error)) {
        return new ConflictException(roleTakenMessage(role));
      }

      return new ConflictException(`${email} is already registered`);
    }

    return error instanceof Error ? error : new Error(String(error));
  }
}
