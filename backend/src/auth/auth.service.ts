import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppConfig } from '../config/configuration';
import { EmailNotVerifiedException } from '../common/exceptions/email-not-verified.exception';
import { logSafe } from '../common/utils/log-safe';
import { AuthenticatedUser, SafeUser, toSafeUser } from '../users/safe-user';
import {
  EmailAlreadyRegisteredError,
  UsersService,
} from '../users/users.service';
import { AccountProvisioningService } from './account-provisioning.service';
import { RegisterDto } from './dto/register.dto';
import { ImpersonationTokenService } from './impersonation-token.service';
import {
  SupabaseAdminService,
  SupabaseEmailNotConfirmedError,
  SupabaseEmailTakenError,
  SupabaseInvalidCredentialsError,
} from './supabase/supabase-admin.service';

/**
 * What a successful sign-in hands back.
 *
 * `accessToken` keeps its name deliberately. It is now a Supabase
 * access token rather than one this API signed, but every client reads
 * it from the same field and puts it in the same `Authorization` header,
 * so nothing downstream has to care which.
 *
 * `refreshToken` and `expiresAt` are new, and are what let the browser
 * keep a session alive past the token's much shorter life — Supabase
 * issues these for an hour by default, where the old self-signed ones
 * lasted twelve. A client that ignores them still works; it just has to
 * sign in again when the hour is up.
 */
export interface LoginResult {
  accessToken: string;
  /** Absent on impersonation, which is deliberately unrefreshable. */
  refreshToken?: string;
  /** Unix seconds, so a client can refresh before rather than after. */
  expiresAt?: number;
  user: SafeUser;
}

/**
 * What registration hands back — notably not a session (see register).
 *
 * Echoes the address so the "check your inbox" screen can name it
 * without the client having to remember what it just posted, and carries
 * an explicit flag rather than leaving the client to infer the gate from
 * the *absence* of a token.
 *
 * Identical for a brand-new account and for an address that already had
 * one. Nothing derived from the user row may appear here — no id, no
 * restaurantId, no createdAt — because there may be no new row, and
 * anything that varies between the two cases undoes the whole point.
 */
export interface RegistrationResult {
  email: string;
  verificationRequired: true;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly appUrl: string;

  constructor(
    private readonly usersService: UsersService,
    private readonly supabase: SupabaseAdminService,
    private readonly provisioning: AccountProvisioningService,
    private readonly impersonationTokens: ImpersonationTokenService,
    configService: ConfigService<AppConfig, true>,
  ) {
    // The *frontend's* origin. Every link Supabase mails is a page a
    // person opens in a browser, not an API route.
    this.appUrl = configService.get('appUrl', { infer: true });
  }

  /**
   * Signs in against Supabase and pairs the result with our own user row.
   *
   * Proxied through this API rather than called from the browser, for
   * three reasons that all still hold after the migration: the per-account
   * throttle on this route (LoginAccountThrottleGuard) sees every attempt;
   * the audit lines below exist at all; and the `EmailNotVerified` error
   * code the sign-in screen keys off stays ours to define. The browser
   * still ends up holding a genuine Supabase session, so it can refresh
   * without us.
   *
   * `clientIp` is only ever used for the audit lines — never for an
   * access decision.
   */
  async login(
    email: string,
    password: string,
    clientIp?: string,
  ): Promise<LoginResult> {
    const session = await this.authenticate(email, password, clientIp);

    // The identity is good; now find who that is here. A Supabase user
    // with no row of ours is the orphan case from a half-finished
    // registration (see AccountProvisioningService) — a valid credential
    // that opens nothing.
    const user = await this.usersService.findById(session.user.id);

    if (!user) {
      this.logger.warn(
        `Login rejected: Supabase identity ${session.user.id} has no user row ` +
          `(email=${logSafe(email)} ip=${logSafe(clientIp)})`,
      );

      throw new UnauthorizedException('Invalid email or password');
    }

    // Bring our copy of "is this address confirmed?" up to date before
    // the gate reads it.
    //
    // This is what completes the sign-up loop. An Owner registers,
    // clicks the link in Supabase's confirmation email, and Supabase
    // marks the address confirmed — in *its* records. Nothing has told
    // this database, so `emailVerifiedAt` is still null and the check
    // below would refuse them for ever, on an account they have just
    // proved they own.
    //
    // Taken from `session.user`, which is what the Auth API returned to
    // this server, and never from the access token: the JWT has no
    // `email_confirmed_at` claim at all, and the `user_metadata.
    // email_verified` flag it does carry is writable by the end user
    // (`supabase.auth.updateUser({ data })`) — so trusting it would let
    // anyone with a session stamp themselves verified.
    const confirmedAt = session.user.email_confirmed_at;

    if (!user.emailVerifiedAt && confirmedAt) {
      await this.usersService.markEmailVerified(user.id);
      user.emailVerifiedAt = new Date(confirmedAt);
    }

    // Supabase already refuses to open a session for an unconfirmed
    // address, so this is the backstop rather than the mechanism — the
    // same relationship EmailVerifiedGuard has to it.
    if (!user.emailVerifiedAt) {
      throw new EmailNotVerifiedException();
    }

    // Successes matter as much as failures: without them nobody can tell
    // a stopped attack from a successful one, and "did they get in?" is
    // the first question asked after a burst of the line above.
    this.logger.log(
      `Login succeeded: user=${user.id} role=${user.role} ` +
        `restaurant=${user.restaurantId ?? 'none'} ip=${logSafe(clientIp)}`,
    );

    return toLoginResult(session, toSafeUser(user));
  }

  /**
   * The Supabase half of sign-in, with every failure collapsed to one
   * indistinguishable answer.
   *
   * Enumeration resistance is Supabase's now rather than ours: it
   * returns `invalid_credentials` for both "no such address" and "wrong
   * password", and takes the same work either way. That replaces the
   * constant-time bcrypt comparison this method used to do by hand.
   */
  private async authenticate(
    email: string,
    password: string,
    clientIp?: string,
  ) {
    try {
      return await this.supabase.signInWithPassword(email, password);
    } catch (error) {
      // The record that makes an attack visible. A failed sign-in
      // otherwise produces one line reading "POST /auth/login -> 401" —
      // no address, no source — so credential stuffing against a single
      // Owner and a room full of staff fat-fingering their passwords
      // are the same log. The address is logged because *which account
      // is being tried* is the question an operator needs answered; the
      // password never is, and the outcome the caller sees is unchanged.
      this.logger.warn(
        `Login failed: email=${logSafe(email)} ip=${logSafe(clientIp)}`,
      );

      if (error instanceof SupabaseEmailNotConfirmedError) {
        // Safe to name: reaching here means the caller already presented
        // the correct password, so this discloses nothing they could not
        // already establish — and it is the one sign-in failure the UI
        // can offer an action for.
        throw new EmailNotVerifiedException();
      }

      if (error instanceof SupabaseInvalidCredentialsError) {
        throw new UnauthorizedException('Invalid email or password');
      }

      throw error;
    }
  }

  /**
   * Self-service restaurant sign-up.
   *
   * Hands back no session. The new Owner is created unconfirmed and
   * Supabase will not open one until the emailed link is clicked, which
   * is the whole point of the gate.
   *
   * The response is identical whether or not the address was already
   * taken. Registration is the one write a stranger can reach, so a 409
   * on a duplicate would let anyone test addresses against the user
   * table one request at a time. Instead the address is always mailed
   * exactly one message — a confirmation link for a genuinely new
   * account, and something appropriate to the existing one otherwise
   * (see notifyExistingAccount) — so the only party who learns which
   * case it was is whoever can read that inbox.
   */
  async register(dto: RegisterDto): Promise<RegistrationResult> {
    try {
      // An unconfirmed signup holds no claim on the address, and neither
      // does an orphaned identity from a half-finished attempt. Both are
      // cleared here so a genuine registration can proceed — see
      // reclaimEmail for why this is safe and why it self-heals.
      await this.provisioning.reclaimEmail(dto.email);

      await this.provisioning.withAuthUser(
        { email: dto.email, password: dto.password, emailConfirm: false },
        (authUserId) =>
          this.usersService.registerRestaurantOwner(dto, authUserId),
      );

      // The admin API that created the identity sends no mail of its
      // own — unlike a client-side signUp — so the confirmation link
      // has to be asked for explicitly, or a new owner waits on an email
      // that never comes.
      await this.resendVerification(dto.email);
    } catch (error) {
      if (
        !(error instanceof EmailAlreadyRegisteredError) &&
        !(error instanceof SupabaseEmailTakenError)
      ) {
        throw error;
      }

      await this.notifyExistingAccount(dto.email);
    }

    return { email: dto.email, verificationRequired: true };
  }

  /**
   * Mails the holder of an already-registered address, when somebody has
   * just tried to sign up with it again.
   *
   * The other half of the uniform response above: the attempt has to
   * produce an email either way, or the *absence* of one becomes the
   * tell for anybody who can watch delivery. Which email depends on the
   * account, and the caller never learns which was sent.
   *
   * A confirmed account gets Supabase's password-reset email: either
   * they forgot they had signed up — and so, most likely, the password —
   * or somebody else is probing their address. That link is exactly
   * what forgot-password would mail to the same address for the same
   * stranger, so this grants nothing new, and it keeps every message on
   * Supabase's sender. Anything still unconfirmed that reclaimEmail
   * declined to replace gets another confirmation link, because for them
   * re-sending really is the helpful answer.
   */
  private async notifyExistingAccount(email: string): Promise<void> {
    const user = await this.usersService.findByEmail(email);

    // Gone between the failed insert and this read. Vanishingly rare,
    // and there is nobody left to notify.
    if (!user) {
      return;
    }

    if (!user.emailVerifiedAt) {
      await this.resendVerification(email);
      return;
    }

    await this.supabase.sendPasswordResetEmail(
      user.email,
      this.resetRedirectUrl,
    );
  }

  /**
   * "Send me that confirmation link again", by address.
   *
   * Unauthenticated by necessity: mandatory verification means the
   * account asking has no session to authenticate with — that is the
   * exact state it is trying to escape. It resolves silently for an
   * address with no account, and for one already confirmed, so that
   * neither case is distinguishable from a link being sent. The
   * controller answers 202 to all three.
   */
  async resendVerification(email: string): Promise<void> {
    await this.supabase.resendConfirmationEmail(email, this.verifyRedirectUrl);
  }

  /**
   * "I forgot my password". Resolves identically whether or not the
   * address belongs to an account — an endpoint that 404s on unknown
   * emails is a user-enumeration oracle, and an unauthenticated one at
   * that. The controller returns 202 regardless for the same reason.
   */
  async forgotPassword(email: string): Promise<void> {
    await this.supabase.sendPasswordResetEmail(email, this.resetRedirectUrl);
  }

  /**
   * Mails a reset link on somebody else's behalf — an Owner sending one
   * to an employee. `requestedBy` is accepted for signature
   * compatibility but is no longer put in the message: Supabase owns
   * the template now, and it has no slot for it.
   *
   * Returns whether the request was accepted, which the Owner-initiated
   * caller reports back — somebody is watching that button and a silent
   * failure would have them waiting on an email that never comes.
   */
  sendPasswordResetEmail(user: Pick<SafeUser, 'email'>): Promise<boolean> {
    return this.supabase.sendPasswordResetEmail(
      user.email,
      this.resetRedirectUrl,
    );
  }

  /**
   * Completes a password reset.
   *
   * The shape of this changed with the move to Supabase. There is no
   * longer a token of ours to redeem: Supabase's recovery link takes the
   * browser to the frontend with a real (if narrow) session already
   * established, and that session is what authorizes this call. So the
   * caller arrives authenticated, and what they present is the new
   * password rather than a secret.
   *
   * Redeeming a recovery link also confirms the address, exactly as
   * before, which means an account that registered but never clicked
   * its confirmation mail can still get in this way. That is intended.
   * Both links are single-use secrets mailed to the same address, so
   * redeeming either proves the same thing — control of that mailbox —
   * and refusing to honour it here would strand an account whose
   * confirmation mail was lost while protecting nothing.
   *
   * A fresh session comes back so that somebody who has just proved they
   * hold the mailbox isn't asked to type the password they set two
   * seconds ago. It is minted *after* the revocation inside setPassword,
   * so it is not itself caught by the cutoff it just moved.
   */
  async resetPassword(
    user: AuthenticatedUser,
    newPassword: string,
  ): Promise<LoginResult> {
    if (user.impersonatedBy) {
      throw new ForbiddenException(
        'You are signed in as another account. Return to your own account before changing a password.',
      );
    }

    await this.usersService.setPassword(user.id, newPassword);
    const confirmed = await this.usersService.markEmailVerified(user.id);

    this.logger.log(`Password reset completed: user=${user.id}`);

    const session = await this.supabase.signInWithPassword(
      confirmed.email,
      newPassword,
    );

    return toLoginResult(session, confirmed);
  }

  /**
   * Sets a staff member's password on someone else's authority — an
   * Owner handing a new one to an employee face to face, rather than
   * mailing a link. Callers are responsible for having established that
   * the actor may manage this account (see StaffCredentialsController).
   *
   * Takes effect immediately and signs out whoever was using the old
   * password, in both senses — see UsersService.setPassword.
   */
  setStaffPassword(userId: string, newPassword: string): Promise<SafeUser> {
    return this.usersService.setPassword(userId, newPassword);
  }

  /**
   * "Sign in as" — hands the actor a token for another account in their
   * own restaurant, without its password. Manager and Kitchen Staff are
   * single shared logins whose password an Owner may not have; this is
   * how they check what those roles actually see.
   *
   * The token carries the target's subject, so after the usual database
   * re-read it grants the target's permissions and no more — an Owner
   * impersonating a Server genuinely loses access to the Owner-only
   * pages for its duration. `act` records who is behind it.
   *
   * No refresh token comes back, and that is the point: a borrowed
   * session cannot be renewed, so the hour is a ceiling rather than a
   * starting point.
   */
  async impersonate(
    actor: AuthenticatedUser,
    target: SafeUser,
  ): Promise<LoginResult> {
    // No chaining. An impersonated session is already borrowed authority;
    // letting it borrow again would make the `act` claim a lie about who
    // is really acting, which is the one thing it exists to record.
    if (actor.impersonatedBy) {
      throw new ForbiddenException(
        'You are already signed in as another account. Return to your own account first.',
      );
    }

    if (actor.id === target.id) {
      throw new BadRequestException('You are already signed in as yourself');
    }

    // Staff accounts are created confirmed (see
    // UsersService.createStaffUser), so this should be unreachable — but
    // "should be unreachable" is not a reason to leave the one bypass
    // route open.
    if (!target.emailVerifiedAt) {
      throw new EmailNotVerifiedException();
    }

    // The only trace this leaves outside the token itself.
    //
    // Everything the borrowed session then does is recorded as the
    // employee: an order marked served stamps Order.servedById with
    // *their* id. Without a line here, an Owner could serve, settle or
    // cancel under a named server's identity and nothing in the system
    // would ever say otherwise — the record would not merely be silent
    // about who acted, it would positively name the wrong person.
    this.logger.warn(
      `Impersonation: ${actor.email} (${actor.id}, ${actor.role}) opened a session as ` +
        `${target.email} (${target.id}, ${target.role}) in restaurant ${target.restaurantId ?? 'none'}.`,
    );

    return {
      accessToken: await this.impersonationTokens.sign(target.id, actor.id),
      user: target,
    };
  }

  /**
   * Signs the caller out everywhere.
   *
   * Refused from a borrowed session, and that refusal is the point. An
   * impersonation token names the *employee* as its subject, so revoking
   * from inside one would sign the real employee out of their own shift
   * because the Owner closed a tab — an Owner looking at the kitchen
   * view must not be able to knock the kitchen offline. The way out of a
   * borrowed session is to return to your own; the borrowed token then
   * expires on its own within the hour and cannot be refreshed.
   *
   * `accessToken` is passed so Supabase can be told as well. It is
   * best-effort: the database cutoff inside revokeSessions is the half
   * that actually decides whether the outstanding token still works, and
   * a sign-out must never be preventable by an unreachable third party.
   */
  async logout(
    actor: AuthenticatedUser,
    accessToken: string | null,
    clientIp?: string,
  ): Promise<void> {
    if (actor.impersonatedBy) {
      throw new ForbiddenException(
        'You are signed in as another account. Return to your own account instead of signing out.',
      );
    }

    await this.usersService.revokeSessions(actor.id);

    if (accessToken) {
      await this.supabase.signOutGlobal(accessToken);
    }

    // Revocation invalidates every outstanding token for this account,
    // so it is the explanation for any 401 that follows on a session
    // that was working a moment ago. Unlogged, that reads as a fault.
    this.logger.log(
      `Sessions revoked (logout): user=${actor.id} role=${actor.role} ` +
        `ip=${logSafe(clientIp)}`,
    );
  }

  /** Where Supabase sends a browser after it confirms an address. */
  private get verifyRedirectUrl(): string {
    return `${this.appUrl}/staff/verify-email`;
  }

  /** Where Supabase sends a browser holding a recovery link. */
  private get resetRedirectUrl(): string {
    return `${this.appUrl}/staff/reset-password`;
  }
}

/**
 * Narrows a Supabase session to the fields a client needs.
 *
 * Deliberately not a spread of the whole thing: a Supabase session also
 * carries its own copy of the user, with `user_metadata` and
 * `app_metadata` attached, and echoing that back would publish a second
 * and subtly different picture of who the caller is alongside SafeUser.
 * One of the two would eventually be read by mistake.
 */
function toLoginResult(
  session: { access_token: string; refresh_token: string; expires_at?: number },
  user: SafeUser,
): LoginResult {
  return {
    accessToken: session.access_token,
    refreshToken: session.refresh_token,
    expiresAt: session.expires_at,
    user,
  };
}
