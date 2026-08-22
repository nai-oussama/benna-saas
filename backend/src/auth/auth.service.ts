import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { AuthTokenType, User } from '@prisma/client';
import { EmailNotVerifiedException } from '../common/exceptions/email-not-verified.exception';
import { logSafe } from '../common/utils/log-safe';
import { verifyPassword } from '../common/utils/password.util';
import { MailService } from '../mail/mail.service';
import { AuthenticatedUser, SafeUser, toSafeUser } from '../users/safe-user';
import {
  EmailAlreadyRegisteredError,
  UsersService,
} from '../users/users.service';
import { AuthTokensService } from './auth-tokens.service';
import { RegisterDto } from './dto/register.dto';
import { JwtPayload } from './strategies/jwt.strategy';

export interface LoginResult {
  accessToken: string;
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

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

// A day: long enough that a signup email read the next morning still
// works, short enough that a forwarded or archived one doesn't linger
// as a live credential. Nothing is blocked while it's unused, so there
// is no cost to it expiring — another can always be requested.
const EMAIL_VERIFICATION_TTL_MS = 24 * HOUR_MS;

// An hour, and far shorter than verification for the obvious reason: this
// link *is* the account until it's spent.
const PASSWORD_RESET_TTL_MS = HOUR_MS;

// "Sign in as" sessions expire in an hour rather than the 12-hour staff
// shift default. An Owner opens one to check what a role can see, not to
// work a service in it — and a borrowed identity left lying in a browser
// is worth strictly less the sooner it dies.
const IMPERSONATION_EXPIRES_IN = '1h';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
    private readonly authTokens: AuthTokensService,
    private readonly mailService: MailService,
  ) {}

  /**
   * `clientIp` is only ever used for the audit lines below — never for
   * an access decision. Optional so nothing but the HTTP route has to
   * know about transport.
   */
  async validateUser(
    email: string,
    password: string,
    clientIp?: string,
  ): Promise<SafeUser> {
    const user = await this.usersService.findByEmail(email);

    // Evaluated before the check below, and deliberately not folded into
    // it. `!user || !(await compare(...))` reads the same and is not the
    // same: `||` short-circuits, so an address with no account would
    // skip bcrypt and answer in milliseconds while a real one spends a
    // few hundred. That difference is an account-enumeration oracle
    // regardless of how carefully the message below is worded — the
    // response says nothing and the clock says everything.
    //
    // verifyPassword spends the same bcrypt round either way; see its
    // comment for the measured gap this closes.
    const passwordMatches = await verifyPassword(
      password,
      user?.passwordHash ?? null,
    );

    // Identical error whether the email doesn't exist or the password is
    // wrong — never reveal which one, that's a user-enumeration leak.
    if (!user || !passwordMatches) {
      // The record that makes an attack visible. Until this existed, a
      // failed sign-in produced one line reading
      // "POST /api/v1/auth/login -> 401" — no address, no source — so
      // credential stuffing against a single Owner and a room full of
      // staff fat-fingering their passwords were the same log. The
      // address is logged because *which account is being tried* is the
      // question an operator needs answered; the password never is, and
      // the outcome the caller sees is unchanged.
      this.logger.warn(
        `Login failed: email=${logSafe(email)} ip=${logSafe(clientIp)}`,
      );

      throw new UnauthorizedException('Invalid email or password');
    }

    // Successes matter as much as failures: without them nobody can tell
    // a stopped attack from a successful one, and "did they get in?" is
    // the first question asked after a burst of the line above.
    this.logger.log(
      `Login succeeded: user=${user.id} role=${user.role} ` +
        `restaurant=${user.restaurantId ?? 'none'} ip=${logSafe(clientIp)}`,
    );

    return toSafeUser(user);
  }

  /**
   * Self-service restaurant sign-up.
   *
   * Hands back no session. The new Owner is created unverified and stays
   * locked out of everything until they click the link — which is the
   * whole point of the gate, and why this can't return a LoginResult the
   * way login does.
   *
   * The response is identical whether or not the address was already
   * taken. Registration is the one write a stranger can reach, so a 409
   * on a duplicate would let anyone test addresses against the user
   * table one request at a time. Instead the address is always mailed
   * exactly one message — a verification link for a genuinely new
   * account, and something appropriate to the existing one otherwise
   * (see notifyExistingAccount) — so the only party who learns which
   * case it was is whoever can read that inbox.
   *
   * A failure to actually send cannot fail the request (see MailService).
   * There is nothing to roll back: an account nobody can get into is
   * precisely what an unverified account already is, and the resend
   * endpoint exists for exactly this.
   */
  async register(dto: RegisterDto): Promise<RegistrationResult> {
    try {
      const owner = await this.usersService.registerRestaurantOwner(dto);
      await this.sendVerificationEmail(owner);
    } catch (error) {
      if (!(error instanceof EmailAlreadyRegisteredError)) {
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
   * A confirmed account gets a warning: either they forgot they had
   * signed up, or somebody else is probing their address, and both are
   * worth knowing.
   *
   * The unverified branch below is now a fallback rather than the usual
   * path. A self-service signup that never confirmed is displaced by the
   * new registration before it ever reaches here (see
   * releaseUnverifiedRegistration) — which is what stops an attacker
   * squatting a stranger's address, and stops us mailing that stranger a
   * link that would confirm the attacker's account. What can still land
   * here is any other unverified row: a staff account whose verification
   * was cleared, or an Owner the release step declined to replace. Those
   * get another link, because for them re-sending really is the helpful
   * answer.
   */
  private async notifyExistingAccount(email: string): Promise<void> {
    const user = await this.usersService.findByEmail(email);

    // Gone between the failed insert and this read. Vanishingly rare,
    // and there is nobody left to notify.
    if (!user) {
      return;
    }

    if (!user.emailVerifiedAt) {
      await this.sendVerificationEmail(toSafeUser(user));
      return;
    }

    await this.mailService.sendAccountExistsNotice({
      email: user.email,
      name: user.name,
    });
  }

  /**
   * Issues a fresh verification link and mails it. Resolves either way —
   * the caller's own operation must not depend on an email provider.
   *
   * An already-verified account is a no-op rather than an error: nothing
   * is gained by re-mailing a link that verifies what is already
   * verified, and the caller must not be able to tell the difference
   * anyway (see resendVerification).
   */
  async sendVerificationEmail(user: SafeUser): Promise<void> {
    if (user.emailVerifiedAt) {
      return;
    }

    const { token } = await this.authTokens.issue(
      user.id,
      AuthTokenType.EMAIL_VERIFICATION,
      EMAIL_VERIFICATION_TTL_MS,
    );

    await this.mailService.sendEmailVerification(
      { email: user.email, name: user.name },
      token,
      EMAIL_VERIFICATION_TTL_MS / HOUR_MS,
    );
  }

  /**
   * "Send me that confirmation link again", by address.
   *
   * Unauthenticated by necessity: mandatory verification means the
   * account asking has no session to authenticate with — that is the
   * exact state it is trying to escape. So this takes the same shape as
   * forgot-password, for the same reason. It resolves silently for an
   * address with no account, and for one that is already verified, so
   * that neither case is distinguishable from a link being sent. The
   * controller answers 202 to all three.
   */
  async resendVerification(email: string): Promise<void> {
    const user = await this.usersService.findByEmail(email);

    if (!user) {
      return;
    }

    await this.sendVerificationEmail(toSafeUser(user));
  }

  async verifyEmail(token: string): Promise<SafeUser> {
    const userId = await this.authTokens.consume(
      token,
      AuthTokenType.EMAIL_VERIFICATION,
    );

    return this.usersService.markEmailVerified(userId);
  }

  /**
   * "I forgot my password". Resolves identically whether or not the
   * address belongs to an account — an endpoint that 404s on unknown
   * emails is a user-enumeration oracle, and an unauthenticated one at
   * that. The controller returns 202 regardless for the same reason.
   */
  async forgotPassword(email: string): Promise<void> {
    const user = await this.usersService.findByEmail(email);

    if (!user) {
      return;
    }

    await this.sendPasswordResetEmail(user);
  }

  /**
   * Mails a reset link. `requestedBy` names the Owner when this was
   * started from the staff page rather than by the account holder, so
   * the recipient can tell an expected reset from a suspicious one.
   *
   * Returns whether the message actually went out — the Owner-initiated
   * caller reports that back, since somebody is watching that button and
   * a silent failure would have them waiting on an email that never
   * comes. The self-service caller ignores it (see forgotPassword).
   */
  async sendPasswordResetEmail(
    user: Pick<User, 'id' | 'email' | 'name'>,
    requestedBy?: string,
  ): Promise<boolean> {
    const { token } = await this.authTokens.issue(
      user.id,
      AuthTokenType.PASSWORD_RESET,
      PASSWORD_RESET_TTL_MS,
    );

    return this.mailService.sendPasswordReset(
      { email: user.email, name: user.name },
      token,
      PASSWORD_RESET_TTL_MS / MINUTE_MS,
      requestedBy,
    );
  }

  /**
   * Redeems a reset link and signs the account straight in, so somebody
   * who has just proved they control the mailbox isn't asked to type the
   * password they set two seconds ago.
   *
   * Redemption also verifies the address, which since verification
   * became mandatory means this is a second way through the gate: an
   * account that registered but never confirmed can use forgot-password
   * to set a password and get in.
   *
   * That is intended, not a hole. Both links are single-use secrets
   * mailed to the same address, so redeeming either proves exactly the
   * same thing — control of that mailbox. Refusing to honour it here
   * would leave an account whose verification mail was lost with no way
   * in, while protecting nothing: an attacker who could read the reset
   * link could equally read the verification one.
   */
  async resetPassword(
    token: string,
    newPassword: string,
  ): Promise<LoginResult> {
    const userId = await this.authTokens.consume(
      token,
      AuthTokenType.PASSWORD_RESET,
    );

    await this.usersService.setPassword(userId, newPassword);
    const user = await this.usersService.markEmailVerified(userId);

    return this.login(user);
  }

  /**
   * Sets a staff member's password on someone else's authority — an
   * Owner handing a new one to an employee face to face, rather than
   * mailing a link. Callers are responsible for having established that
   * the actor may manage this account (see StaffCredentialsController).
   *
   * Any reset link outstanding for the account is retired in the same
   * breath: one already sitting in an inbox would otherwise still work,
   * letting whoever prompted the reset change the password back.
   */
  async setStaffPassword(
    userId: string,
    newPassword: string,
  ): Promise<SafeUser> {
    const user = await this.usersService.setPassword(userId, newPassword);
    await this.authTokens.invalidateAll(userId, AuthTokenType.PASSWORD_RESET);

    return user;
  }

  /**
   * "Sign in as" — hands the actor a token for another account in their
   * own restaurant, without its password. Manager and Kitchen Staff are
   * single shared logins whose password an Owner may not have; this is
   * how they check what those roles actually see.
   *
   * The resulting token carries the target's role, so it grants the
   * target's permissions and no more — an Owner impersonating a Server
   * genuinely loses access to the Owner-only pages for its duration.
   * `act` records who is behind it (see JwtPayload).
   */
  impersonate(actor: AuthenticatedUser, target: SafeUser): LoginResult {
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

    // Same rule as login(), enforced separately because this is the one
    // other place a staff token is signed. Staff accounts are created
    // verified (see UsersService.createStaffUser), so this should be
    // unreachable — but "should be unreachable" is not a reason to let
    // the one bypass route stay open.
    if (!target.emailVerifiedAt) {
      throw new EmailNotVerifiedException();
    }

    // The only trace this leaves outside the token itself.
    //
    // Everything the borrowed session then does is recorded as the
    // employee: an order marked served stamps Order.servedById with
    // *their* id, which is the column the whole single-login-per-role
    // rule exists to make meaningful (see staff-roles.ts). Without a
    // line here, an Owner could serve, settle or cancel under a named
    // server's identity and nothing in the system would ever say
    // otherwise — the record would not merely be silent about who
    // acted, it would positively name the wrong person.
    //
    // A log line is the honest limit of what can be added without a
    // schema change; it is not queryable and it is not tamper-evident.
    // See the remaining-risk note in the audit: the durable version of
    // this belongs in a real audit table alongside role changes and
    // restaurant deletion.
    this.logger.warn(
      `Impersonation: ${actor.email} (${actor.id}, ${actor.role}) opened a session as ` +
        `${target.email} (${target.id}, ${target.role}) in restaurant ${target.restaurantId ?? 'none'}.`,
    );

    return {
      accessToken: this.jwtService.sign(this.payloadFor(target, actor.id), {
        expiresIn: IMPERSONATION_EXPIRES_IN,
      }),
      user: target,
    };
  }

  /**
   * Signs the caller out everywhere.
   *
   * The staff session is a stateless JWT, so before this existed "log
   * out" could only mean "the browser forgot its copy" — a token lifted
   * from a shared terminal, a stolen laptop or an XSS payload kept
   * working for the rest of its twelve hours and the user had no way to
   * stop it. Now the account carries a cutoff and every older token is
   * refused on its next request.
   *
   * Refused from a borrowed session, and that refusal is the point. An
   * impersonation token names the *employee* as its subject, so
   * revoking from inside one would sign the real employee out of their
   * own shift because the Owner closed a tab — an Owner looking at the
   * kitchen view must not be able to knock the kitchen offline. The way
   * out of a borrowed session is to return to your own (the frontend
   * parks it for exactly this); the borrowed token then expires on its
   * own within the hour.
   */
  async logout(actor: AuthenticatedUser, clientIp?: string): Promise<void> {
    if (actor.impersonatedBy) {
      throw new ForbiddenException(
        'You are signed in as another account. Return to your own account instead of signing out.',
      );
    }

    await this.usersService.revokeSessions(actor.id);

    // Revocation invalidates every outstanding token for this account,
    // so it is the explanation for any 401 that follows on a session
    // that was working a moment ago. Unlogged, that reads as a fault.
    this.logger.log(
      `Sessions revoked (logout): user=${actor.id} role=${actor.role} ` +
        `ip=${logSafe(clientIp)}`,
    );
  }

  /**
   * Mints the session. Every route that hands a staff JWT to a browser
   * goes through here, which is what makes it the right place to refuse
   * an unconfirmed address: the account doesn't get a weakened session
   * or a session that fails at the first guard, it gets no session at
   * all. EmailVerifiedGuard is the backstop, not the mechanism.
   *
   * Safe to name the reason (see EmailNotVerifiedException) — reaching
   * this line means the caller already presented the right password, or
   * redeemed a link mailed to the address itself.
   */
  login(user: SafeUser): LoginResult {
    if (!user.emailVerifiedAt) {
      throw new EmailNotVerifiedException();
    }

    return {
      accessToken: this.jwtService.sign(this.payloadFor(user)),
      user,
    };
  }

  private payloadFor(user: SafeUser, actorId?: string): JwtPayload {
    return {
      sub: user.id,
      restaurantId: user.restaurantId,
      role: user.role,
      ...(actorId ? { act: actorId } : {}),
    };
  }
}
