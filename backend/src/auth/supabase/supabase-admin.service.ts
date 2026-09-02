import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  createClient,
  isAuthApiError,
  type Session,
} from '@supabase/supabase-js';
import { AppConfig } from '../../config/configuration';
import { PrismaService } from '../../database';

/**
 * Taken from `createClient` rather than written as `SupabaseClient`,
 * whose default generic parameters do not match what the factory
 * actually returns.
 */
type SupabaseJsClient = ReturnType<typeof createClient>;

/**
 * The address already has a Supabase account.
 *
 * Deliberately *not* an HttpException, for the same reason
 * EmailAlreadyRegisteredError isn't: registration is the one write a
 * stranger can reach, so a response that distinguishes "created" from
 * "already taken" is a user-enumeration oracle. The caller decides what
 * to say, and the registration caller says the same thing either way.
 */
export class SupabaseEmailTakenError extends Error {
  constructor(readonly email: string) {
    super(`${email} already has a Supabase account`);
    this.name = 'SupabaseEmailTakenError';
  }
}

/** Wrong password, or no such account. Never says which. */
export class SupabaseInvalidCredentialsError extends Error {
  constructor() {
    super('Invalid email or password');
    this.name = 'SupabaseInvalidCredentialsError';
  }
}

/**
 * Supabase refused to open a session because the address has not been
 * confirmed. Distinguished from the above because it is the one sign-in
 * failure the login screen can offer an action for — see
 * EmailNotVerifiedException, which the caller maps this onto.
 */
export class SupabaseEmailNotConfirmedError extends Error {
  constructor() {
    super('Email address is not confirmed');
    this.name = 'SupabaseEmailNotConfirmedError';
  }
}

/** Anything else Supabase said no to. Always logged with its cause. */
export class SupabaseAdminError extends Error {
  constructor(operation: string, cause: string) {
    super(`Supabase ${operation} failed: ${cause}`);
    this.name = 'SupabaseAdminError';
  }
}

export interface CreateAuthUserInput {
  email: string;
  password: string;
  /**
   * Whether to mark the address confirmed without mailing anything.
   *
   * True for accounts an Owner creates for their staff — the single
   * shared Manager and Kitchen Staff logins are routinely pointed at a
   * mailbox nobody reads, or one that does not exist at all, and
   * requiring a click there would strand exactly the accounts a whole
   * shift signs into. Nobody reaches that path without an authenticated
   * Owner or Manager of the restaurant having already decided the
   * account should exist, so there is no stranger to stop.
   *
   * False for self-service Owner registration, which is reachable by
   * anyone and where proving the mailbox is the entire point.
   */
  emailConfirm: boolean;
}

/**
 * Every call this API makes into Supabase Auth, in one place.
 *
 * Two clients, and the split is a security boundary rather than tidiness:
 *
 *   - `admin` carries the service-role key, which bypasses every policy
 *     Supabase has. It is used only for writes this API has *already*
 *     authorized itself — creating an employee's account, setting a
 *     password an Owner chose, revoking sessions.
 *   - `auth` carries the anon key and makes the calls a user is entitled
 *     to make on their own behalf: signing in, asking for a reset link.
 *     Running those with the service role would silently lift the rate
 *     limits and abuse protections that make them safe to expose, which
 *     is precisely backwards — they are the endpoints reachable by
 *     strangers.
 *
 * Neither client persists a session or auto-refreshes: this is a server
 * process handling many users, and a client that quietly remembered the
 * last one to sign in would be a cross-request identity leak.
 */
@Injectable()
export class SupabaseAdminService implements OnModuleInit {
  private readonly logger = new Logger(SupabaseAdminService.name);
  private readonly admin: SupabaseJsClient;
  private readonly auth: SupabaseJsClient;
  private readonly projectUrl: string;

  constructor(
    configService: ConfigService<AppConfig, true>,
    private readonly prisma: PrismaService,
  ) {
    const supabase = configService.get('supabase', { infer: true });
    this.projectUrl = supabase.url;

    const clientOptions = {
      auth: { persistSession: false, autoRefreshToken: false },
    };

    this.admin = createClient(
      supabase.url,
      supabase.serviceRoleKey,
      clientOptions,
    );
    this.auth = createClient(supabase.url, supabase.anonKey, clientOptions);
  }

  onModuleInit(): void {
    // Names the project without printing either key. Pointing a
    // deployment at the wrong Supabase project fails in ways that look
    // like anything but a misconfiguration — tokens verify against one
    // project's keys while accounts are created in another — so it is
    // worth one line at boot to make the binding visible.
    this.logger.log(`Supabase Auth configured: ${this.projectUrl}`);
  }

  /**
   * Creates the identity. The caller is responsible for deleting it
   * again if whatever it was creating the identity *for* then fails —
   * see AccountProvisioningService.withAuthUser, which is the only
   * thing that should call this directly.
   */
  async createUser(input: CreateAuthUserInput): Promise<string> {
    const { data, error } = await this.admin.auth.admin.createUser({
      email: input.email,
      password: input.password,
      email_confirm: input.emailConfirm,
    });

    if (error) {
      // Supabase reports a taken address under two codes depending on
      // which uniqueness check tripped; both mean the same thing here.
      if (
        isAuthApiError(error) &&
        (error.code === 'email_exists' || error.code === 'user_already_exists')
      ) {
        throw new SupabaseEmailTakenError(input.email);
      }

      throw new SupabaseAdminError('createUser', error.message);
    }

    if (!data.user) {
      throw new SupabaseAdminError('createUser', 'no user returned');
    }

    return data.user.id;
  }

  /**
   * Removes an identity. A missing user resolves rather than throwing:
   * this is the compensating half of a two-phase create and the cleanup
   * pass for orphans, and both are expected to run against ids that may
   * already be gone. Failing there would turn a successful recovery
   * into an error.
   */
  async deleteUser(authUserId: string): Promise<void> {
    const { error } = await this.admin.auth.admin.deleteUser(authUserId);

    if (error && !(isAuthApiError(error) && error.code === 'user_not_found')) {
      throw new SupabaseAdminError('deleteUser', error.message);
    }
  }

  /** Replaces a password on authority established elsewhere. */
  async updatePassword(authUserId: string, password: string): Promise<void> {
    const { error } = await this.admin.auth.admin.updateUserById(authUserId, {
      password,
    });

    if (error) {
      throw new SupabaseAdminError('updatePassword', error.message);
    }
  }

  /** Marks an address confirmed without mailing anything. */
  async confirmEmail(authUserId: string): Promise<void> {
    const { error } = await this.admin.auth.admin.updateUserById(authUserId, {
      email_confirm: true,
    });

    if (error) {
      throw new SupabaseAdminError('confirmEmail', error.message);
    }
  }

  /**
   * Revokes every refresh token on the account, so no live session can
   * be renewed.
   *
   * This does **not** invalidate access tokens already issued — those
   * stay valid until their own `exp`. Closing that window is the job of
   * the `passwordChangedAt` / `sessionsRevokedAt` cutoffs, which the
   * request path checks against a freshly-read user row. See
   * session-cutoff.ts for why both halves are required.
   *
   * Best-effort by design: it must never be able to *prevent* a sign-out.
   * The database stamp is the load-bearing half and it is transactional;
   * this is the half that stops renewal, and a failure here leaves the
   * caller no worse off than before Supabase was involved at all.
   */
  async signOutGlobal(accessToken: string): Promise<boolean> {
    const { error } = await this.admin.auth.admin.signOut(
      accessToken,
      'global',
    );

    if (error) {
      this.logger.warn(
        `Supabase global sign-out failed (session cutoff still applied): ${error.message}`,
      );
      return false;
    }

    return true;
  }

  /**
   * Revokes every session an account has, by user id.
   *
   * **Why this is a raw DELETE and not an API call.** The admin API
   * offers exactly one revocation method, `signOut(jwt, scope)`, and it
   * takes a *token*. That is fine for signing yourself out, where the
   * request carries one. It is no use at all for the case that matters
   * most — an Owner resetting an employee's password, or a password
   * reset redeemed from an email — where all we have is a user id and
   * the session we need to end belongs to somebody else entirely.
   * `listUsers` cannot find it either; there is no per-user session
   * endpoint.
   *
   * Doing nothing is not an option, and it is worth being precise about
   * why. The `passwordChangedAt` / `sessionsRevokedAt` cutoffs reject
   * *access* tokens issued before the cutoff, which is what closes the
   * window on the token already in someone's hands. They do nothing
   * about the refresh token, and a Supabase session that refreshes
   * after the cutoff mints an access token whose `iat` is *later* than
   * the cutoff — so it passes the check. Leave refresh tokens alone and
   * "reset the password to lock them out" quietly stops working, which
   * is the one thing a password reset is usually for.
   *
   * Reports on whether an admin password update revokes sessions by
   * itself are contradictory across GoTrue versions, so this does not
   * depend on it either way.
   *
   * `auth.refresh_tokens.session_id` references `auth.sessions` ON
   * DELETE CASCADE (verified against this project's schema), so
   * removing the session rows takes every refresh token with them.
   *
   * This is the one place the application *writes* to the `auth` schema.
   * It is deliberately confined to this method, runs only on the rare
   * revocation paths (sign-out, password change) rather than per
   * request, and touches no migration — so the shadow-database
   * constraint that ruled out triggers is unaffected.
   */
  async revokeAllSessions(authUserId: string): Promise<number> {
    const deleted = await this.prisma.$executeRaw`
      DELETE FROM auth.sessions WHERE user_id = ${authUserId}::uuid
    `;

    return deleted;
  }

  /**
   * Exchanges a password for a session. Goes out with the anon key, not
   * the service role — this is the one call in this file a stranger can
   * cause, and it must stay inside Supabase's own abuse limits.
   *
   * Every failure is collapsed to one of two errors, and the mapping is
   * deliberate: `invalid_credentials` covers both "no such address" and
   * "wrong password", which is what keeps sign-in from being an
   * enumeration oracle. `email_not_confirmed` is broken out only
   * because reaching it means the caller already presented the correct
   * password, so naming the reason discloses nothing they could not
   * already establish.
   */
  async signInWithPassword(email: string, password: string): Promise<Session> {
    const { data, error } = await this.auth.auth.signInWithPassword({
      email,
      password,
    });

    if (error) {
      if (isAuthApiError(error) && error.code === 'email_not_confirmed') {
        throw new SupabaseEmailNotConfirmedError();
      }

      if (isAuthApiError(error) && error.code === 'invalid_credentials') {
        throw new SupabaseInvalidCredentialsError();
      }

      throw new SupabaseAdminError('signInWithPassword', error.message);
    }

    if (!data.session) {
      throw new SupabaseAdminError('signInWithPassword', 'no session returned');
    }

    return data.session;
  }

  /**
   * Asks Supabase to mail a password-reset link.
   *
   * Resolves whether or not the address has an account — Supabase
   * answers uniformly and so must we, for the same reason
   * AuthService.forgotPassword always resolves: an endpoint that
   * behaves differently for a known address is an unauthenticated
   * enumeration oracle.
   *
   * Returns whether the request was accepted, which the *Owner-initiated*
   * caller reports back (somebody is watching that button and a silent
   * failure would have them waiting on an email that never comes). The
   * self-service caller ignores it.
   */
  async sendPasswordResetEmail(
    email: string,
    redirectTo: string,
  ): Promise<boolean> {
    const { error } = await this.auth.auth.resetPasswordForEmail(email, {
      redirectTo,
    });

    if (error) {
      this.logger.warn(`Supabase password reset mail failed: ${error.message}`);
      return false;
    }

    return true;
  }

  /**
   * Another copy of the confirmation email, by address.
   *
   * Same uniform-resolution rule as above: silent for an address with no
   * account and for one already confirmed, so that neither is
   * distinguishable from a link being sent.
   */
  async resendConfirmationEmail(
    email: string,
    redirectTo: string,
  ): Promise<boolean> {
    const { error } = await this.auth.auth.resend({
      type: 'signup',
      email,
      options: { emailRedirectTo: redirectTo },
    });

    if (error) {
      this.logger.warn(`Supabase confirmation resend failed: ${error.message}`);
      return false;
    }

    return true;
  }
}
