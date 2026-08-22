import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, StaffRole, User } from '@prisma/client';
import { PrismaService } from '../database';
import { hashPassword } from '../common/utils/password.util';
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
 * Frees an email address that an *unverified* signup is sitting on.
 *
 * Registration is open to anyone, and until now the first person to
 * type an address owned it forever. Someone could register
 * `owner@a-real-restaurant.test`, never open the mailbox, and the real
 * owner could never sign up: their attempt found the address taken and
 * — worse — mailed them the verification link belonging to the
 * squatter's account. A victim who clicked it would confirm the
 * attacker's restaurant, under the attacker's password, on the victim's
 * own address.
 *
 * The fix is to stop treating an unconfirmed signup as ownership. Only
 * a verified account owns an address; an unverified one is an unproven
 * request, and a later request from someone who can actually read that
 * mailbox supersedes it. Nothing of value is destroyed, because an
 * unverified Owner cannot sign in at all (see AuthService.login) and so
 * cannot have created a table, a menu or an order.
 *
 * Three things make this safe to do silently:
 *
 *   - Only a self-service OWNER row is ever replaced. Staff accounts are
 *     created already-verified (see createStaffUser), so they never
 *     match, and SYSTEM_ADMIN has no restaurant to remove.
 *   - The caller's response is unchanged either way — a replaced signup
 *     and a brand-new one both answer "check your inbox" — so this adds
 *     no way to tell whether an address was taken. See
 *     AuthService.register.
 *   - Trial claims written for the abandoned restaurant go with it.
 *     TrialClaim.restaurantId is SetNull precisely so evidence outlives
 *     a deleted restaurant, which is right for a business that used its
 *     trial and exactly wrong here: the squatter's claims match the real
 *     owner on OWNER_EMAIL, so leaving them would let an attacker burn
 *     a stranger's free trial by registering their address once.
 *
 * The tradeoff accepted: a genuine signup that has not yet clicked its
 * link can be displaced by someone re-registering the same address. The
 * displacer gains nothing (they still cannot verify a mailbox they do
 * not control) and the real owner simply registers again, which is a far
 * better failure than an address locked away permanently.
 */
async function releaseUnverifiedRegistration(
  tx: Prisma.TransactionClient,
  email: string,
): Promise<void> {
  const existing = await tx.user.findUnique({
    where: { email },
    select: { emailVerifiedAt: true, restaurantId: true, role: true },
  });

  // Nothing there, or a confirmed account that genuinely owns the
  // address — leave it alone and let the unique index reject the insert,
  // which the caller turns into the same uniform answer as ever.
  if (
    !existing ||
    existing.emailVerifiedAt ||
    existing.role !== StaffRole.OWNER ||
    !existing.restaurantId
  ) {
    return;
  }

  await tx.trialClaim.deleteMany({
    where: { restaurantId: existing.restaurantId },
  });

  // Cascades to the Owner row and the subscription (see schema.prisma),
  // which is why the user is not deleted separately.
  await tx.restaurant.delete({ where: { id: existing.restaurantId } });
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
   * Self-service sign-up. The restaurant and its Owner are created in a
   * single transaction: an Owner with no restaurant can't log into
   * anything useful, and a restaurant with no Owner is unreachable — a
   * half-applied signup would leave orphaned rows behind either way.
   *
   * The new Owner is left unverified (emailVerifiedAt stays null), which
   * is what keeps them out of everything until they click the link —
   * see EmailVerifiedGuard.
   *
   * A taken email raises EmailAlreadyRegisteredError rather than an
   * HttpException, because the caller must *not* turn it into a distinct
   * response: this is the one endpoint a stranger can use to ask "does
   * this address have an account?". AuthService.register decides what to
   * say, and says the same thing either way.
   *
   * The password is hashed before the insert is attempted, so the
   * expensive part of the request happens on the duplicate path too. A
   * bcrypt round is far and away the dominant cost here; skipping it
   * when the email is taken would make the timing alone answer the
   * question the uniform response refuses to.
   */
  async registerRestaurantOwner(
    dto: RegisterRestaurantOwnerInput,
  ): Promise<SafeUser> {
    const passwordHash = await hashPassword(dto.password);

    try {
      const owner = await this.prisma.$transaction(async (tx) => {
        // An unverified signup holds no claim on the address (see
        // releaseUnverifiedRegistration). Runs inside the same
        // transaction as the create below, so the address is never
        // briefly free for a third registration to take.
        await releaseUnverifiedRegistration(tx, dto.email);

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
            restaurantId: restaurant.id,
            email: dto.email,
            passwordHash,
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

    await this.assertRoleUnfilled(restaurantId, dto.role);

    const passwordHash = await hashPassword(dto.password);

    try {
      const user = await this.prisma.user.create({
        data: {
          restaurantId,
          email: dto.email,
          passwordHash,
          name: dto.name,
          role: dto.role,
          roleSlot: roleSlotFor(dto.role),
          // Verified on creation, unlike a self-service Owner. The gate
          // exists to stop a stranger conjuring a tenant out of an
          // address they don't own; nobody reaches this method without
          // an authenticated Owner or Manager of *this* restaurant
          // already having decided the account should exist, so there is
          // no stranger to stop. Requiring a click here would instead
          // strand the accounts most likely to be pointed at a shared or
          // placeholder mailbox — the single Kitchen Staff and Manager
          // logins a whole shift signs into (see staff-roles.ts) — with
          // no way in, since the Owner sets their password by hand
          // rather than mailing them anything.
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
   * `passwordChangedAt` is stamped in the same write, which is what
   * evicts sessions: every JWT issued before this instant stops being
   * accepted on its next request (see JwtStrategy). Without it, "reset
   * the password" would lock nobody out — whoever was already signed in
   * with the old one would simply carry on for the rest of the token's
   * 12 hours, which is precisely the person a reset is usually aimed at.
   */
  async setPassword(id: string, newPassword: string): Promise<SafeUser> {
    const passwordHash = await hashPassword(newPassword);

    const user = await this.prisma.user.update({
      where: { id },
      data: { passwordHash, passwordChangedAt: new Date() },
    });

    return toSafeUser(user);
  }

  /**
   * Signs every live session for this account out.
   *
   * Stamps the cutoff JwtStrategy already consults, which is what turns
   * a stateless token into a revocable one without adding a session
   * table or a denylist: no token is tracked, but every token older than
   * this instant is refused on its next request, over REST and over the
   * WebSocket alike.
   *
   * Deliberately account-wide rather than per-token. A JWT here carries
   * no `jti`, so there is nothing to revoke individually — and "sign me
   * out" from a device someone may have just walked off with is far
   * better served by ending all of them than by ending the one the
   * thief is not holding.
   */
  async revokeSessions(id: string): Promise<void> {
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

  async removeStaffUser(restaurantId: string, id: string): Promise<SafeUser> {
    const user = await this.prisma.user.findUnique({ where: { id } });

    // Scoped by restaurantId in the same check as existence, so a staff
    // id from another tenant is indistinguishable from a missing one.
    if (!user || user.restaurantId !== restaurantId) {
      throw new NotFoundException(`Staff user ${id} not found`);
    }

    await this.prisma.user.delete({ where: { id } });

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
