import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../database';
import { logSafe } from '../common/utils/log-safe';
import {
  CreateAuthUserInput,
  SupabaseAdminService,
  SupabaseEmailTakenError,
} from './supabase/supabase-admin.service';

/**
 * Creating a staff account now writes to two stores that cannot share a
 * transaction: Supabase Auth holds the identity, Postgres holds the
 * authorization row. This service owns the *sequencing* of those two
 * writes — everything about what the Postgres side actually contains
 * stays in UsersService, which is where the business rules already live.
 *
 * Why not a database trigger on `auth.users`, which would make the whole
 * thing atomic:
 *
 *   - It breaks the toolchain. `prisma migrate dev` replays migrations
 *     against a shadow database that has no `auth` schema, and
 *     `npm run prisma:check` diffs against the schema file. A migration
 *     creating a trigger on `auth.users` fails both.
 *   - It would fork the business logic across two languages.
 *     Registration needs the restaurant's name, phone and address, and
 *     has to decide trial eligibility — which means the phone/name
 *     normalisation in business-identity.util.ts and the TrialClaim
 *     collision handling in SubscriptionsService.provision. A trigger
 *     would mean smuggling those through raw_user_meta_data and
 *     reimplementing them in plpgsql, in parallel with the TypeScript
 *     that already does it correctly.
 *
 * So: a two-phase create with a compensating delete, below.
 */
@Injectable()
export class AccountProvisioningService {
  private readonly logger = new Logger(AccountProvisioningService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly supabase: SupabaseAdminService,
  ) {}

  /**
   * Creates the Supabase identity, runs `work` with its id, and deletes
   * the identity again if `work` throws.
   *
   * This is the compensating-transaction pattern expressed exactly once.
   * `work` is the ordinary Prisma `$transaction` that creates whatever
   * the identity is for — a restaurant and its Owner and their trial, or
   * a single employee row — so the database side keeps its full
   * atomicity guarantee and only the pairing across the two stores is
   * managed here.
   *
   * **The failure mode, stated plainly.** If this process dies between
   * the identity being created and the compensating delete running, an
   * orphaned Supabase user with no Postgres row survives. Three things
   * bound the damage:
   *
   *   1. It cannot authenticate. SupabaseAuthStrategy 401s when the
   *      user row is missing, so the orphan holds a valid credential
   *      that opens nothing at all.
   *   2. It self-heals. `reclaimEmail` below deletes it on the next
   *      registration attempt for that address, so a user who simply
   *      tries again succeeds.
   *   3. What it costs meanwhile is the address: `auth.users.email` is
   *      unique, so until it is swept, that address cannot register.
   *      Which is exactly why (2) exists.
   *
   * The residual gap is an orphan for an address nobody ever retries.
   * Nothing in the request path will ever collect it; that is what
   * scripts/sweep-orphan-auth-users.ts is for.
   */
  async withAuthUser<T>(
    input: CreateAuthUserInput,
    work: (authUserId: string) => Promise<T>,
  ): Promise<T> {
    const authUserId = await this.supabase.createUser(input);

    try {
      return await work(authUserId);
    } catch (error) {
      // Compensate, then re-throw the *original* failure. A cleanup
      // problem must never mask the reason the operation actually
      // failed — the caller needs to hear about the duplicate role slot
      // or the constraint violation, not about Supabase.
      await this.compensate(authUserId, input.email);
      throw error;
    }
  }

  /**
   * Deletes an identity whose Postgres row never materialised.
   *
   * Swallows its own failure on purpose: it runs on a path that is
   * already failing, and the caller is about to re-throw something more
   * informative. The line it logs is the only durable record that an
   * orphan may exist, so it names the address and the id the sweep
   * script will need.
   */
  private async compensate(authUserId: string, email: string): Promise<void> {
    try {
      await this.supabase.deleteUser(authUserId);
    } catch (cleanupError) {
      this.logger.error(
        `Orphaned Supabase auth user left behind: id=${authUserId} ` +
          `email=${logSafe(email)}. It cannot sign in (no users row), and the ` +
          `next registration for this address will reclaim it. Cause: ` +
          `${cleanupError instanceof Error ? cleanupError.message : String(cleanupError)}`,
      );
    }
  }

  /**
   * Frees an address that no live account is entitled to hold, so a
   * genuine registration can proceed.
   *
   * Two different situations end up here, and it is the same work for
   * both:
   *
   *   - **An unverified signup.** Until it is confirmed, a registration
   *     is an unproven request rather than ownership. Someone could
   *     otherwise register `owner@a-real-restaurant.test`, never open
   *     the mailbox, and lock the real owner out permanently — and
   *     worse, the real owner's attempt would mail *them* a link that
   *     confirms the squatter's account under the squatter's password.
   *     Only a confirmed account owns an address.
   *   - **An orphan** from a two-phase create that died halfway (see
   *     withAuthUser). Nobody owns it; it is debris.
   *
   * Ordering is deliberate: **Postgres first, Supabase second.**
   *
   *   - If the Postgres delete fails, nothing has changed anywhere and
   *     the caller sees an ordinary failure.
   *   - If it succeeds and the Supabase delete then fails, what is left
   *     is an auth-only orphan — which this same method sweeps on the
   *     next attempt. Every intermediate state is recoverable by
   *     retrying the same endpoint.
   *
   * The reverse order has no such property: deleting the identity first
   * and then failing to delete the Postgres row would free the address
   * in Supabase while a restaurant still holds a TrialClaim against it,
   * handing out a second free trial.
   *
   * Returns whether anything was actually released, purely for logging.
   * The caller's response must not vary on it — see AuthService.register,
   * which answers identically either way.
   */
  async reclaimEmail(email: string): Promise<boolean> {
    const existing = await this.prisma.user.findUnique({
      where: { email },
      select: {
        id: true,
        emailVerifiedAt: true,
        restaurantId: true,
        role: true,
      },
    });

    // A confirmed account genuinely owns the address. Leave it alone and
    // let the unique constraint reject the insert, which the caller
    // turns into the same uniform answer as ever.
    if (existing?.emailVerifiedAt) {
      return false;
    }

    if (existing) {
      await this.releaseUnverifiedRow(existing);
    }

    // Runs whether or not a Postgres row was found. When there was one,
    // this is the second half of releasing it; when there wasn't, this
    // is the orphan sweep — an identity with no row is exactly what a
    // crashed two-phase create leaves behind.
    const orphanId = await this.findAuthUserIdByEmail(email);

    if (orphanId) {
      await this.supabase.deleteUser(orphanId);
      this.logger.log(
        `Reclaimed Supabase identity for ${logSafe(email)} (id=${orphanId})`,
      );
    }

    return existing !== null || orphanId !== null;
  }

  /**
   * Removes the Postgres side of an unverified account.
   *
   * Only a self-service Owner is ever replaced wholesale. Staff accounts
   * are created already-confirmed, so they never match; a SYSTEM_ADMIN
   * has no restaurant to remove. Anything else unverified — a staff
   * account whose verification was cleared, say — has its user row
   * deleted but no restaurant torn down with it.
   *
   * Trial claims go with the restaurant. TrialClaim.restaurantId is
   * SetNull precisely so evidence outlives a deleted restaurant, which
   * is right for a business that used its trial and exactly wrong here:
   * the squatter's claims match the real owner on OWNER_EMAIL, so
   * leaving them would let an attacker burn a stranger's free trial by
   * registering their address once.
   */
  private async releaseUnverifiedRow(existing: {
    id: string;
    restaurantId: string | null;
    role: string;
  }): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      if (existing.role === 'OWNER' && existing.restaurantId) {
        await tx.trialClaim.deleteMany({
          where: { restaurantId: existing.restaurantId },
        });

        // Cascades to the Owner row and the subscription (see
        // schema.prisma), which is why the user is not deleted
        // separately here.
        await tx.restaurant.delete({ where: { id: existing.restaurantId } });
        return;
      }

      await tx.user.delete({ where: { id: existing.id } });
    });
  }

  /**
   * Looks up an identity by address, straight out of `auth.users`.
   *
   * Read directly rather than through the admin API because
   * `auth.admin.listUsers()` paginates and takes no email filter — the
   * only way to answer "is there an identity for this address?" through
   * it is to walk every page of every user in the project, which is
   * neither correct under concurrency nor affordable.
   *
   * This is a read, and only a read. It does not put `auth` into any
   * Prisma migration, so the shadow-database constraint that ruled out
   * triggers is untouched. `auth.users.email` is stable, documented
   * surface — the same column the dashboard lists accounts by.
   */
  private async findAuthUserIdByEmail(email: string): Promise<string | null> {
    const rows = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT id::text AS id
      FROM auth.users
      WHERE lower(email) = lower(${email})
      LIMIT 1
    `;

    return rows[0]?.id ?? null;
  }

  /**
   * Whether an address is already spoken for by a *confirmed* account.
   *
   * Callers use this only to decide which notification to send, never
   * to shape a response — see AuthService.register, whose answer is
   * identical either way.
   */
  isEmailTakenError(error: unknown): error is SupabaseEmailTakenError {
    return error instanceof SupabaseEmailTakenError;
  }
}
