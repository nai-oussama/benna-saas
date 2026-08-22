import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
} from '@nestjs/common';
import { Request } from 'express';
import { ThrottlerException, ThrottlerStorage } from '@nestjs/throttler';

/**
 * Guesses allowed against one email address per window, from everywhere
 * combined. Deliberately looser than the per-IP budget on the same route
 * (5/min): this is the ceiling for an attacker who has many addresses,
 * not the limit a person types into a login form.
 */
const ACCOUNT_THROTTLE_TTL_MS = 60_000;
const ACCOUNT_THROTTLE_LIMIT = 10;

/**
 * How long an account stays refused once its budget is spent. Equal to
 * the window, so the refusal lasts exactly as long as the burst that
 * caused it and nothing accumulates across windows.
 *
 * Must not be zero. ThrottlerStorageService treats an elapsed block as
 * "unblock and start the count again", so a zero duration resets the
 * counter on the very next request and the limit never actually binds.
 */
const ACCOUNT_BLOCK_MS = ACCOUNT_THROTTLE_TTL_MS;

/**
 * Rate-limits login by the account being attempted, not by who is
 * attempting it.
 *
 * The route already carries a per-IP budget, and that is the right
 * control for the ordinary case — one person, one browser, a forgotten
 * password. It does nothing about the case it was never keyed to see: a
 * credential-stuffing run spread across a botnet, where every request
 * comes from a fresh address and each IP stays comfortably inside its
 * own allowance while a single account absorbs thousands of guesses.
 * Per-IP limits cannot express "this account is under attack", because
 * the account is not what they count.
 *
 * So this counts the other axis. The two compose: an attacker is capped
 * at 5/min from any one address *and* 10/min against any one account, no
 * matter how many addresses they have.
 *
 * **This is a throttle, not a lockout, and the distinction is the whole
 * design.** A counter that latches until an admin or a timer clears it
 * hands anyone a denial-of-service against any account they can name —
 * submit rubbish passwords for the Owner every few minutes and the
 * restaurant cannot get in all service. Here the window is a rolling
 * minute and nothing persists, so the worst an attacker achieves is
 * making a legitimate sign-in wait, and only while they keep paying to
 * do it. That is a much better trade than latching state, and it is why
 * there is no `lockedUntil` column anywhere near this.
 *
 * Successful logins are counted too. Not distinguishing them keeps the
 * guard stateless — it needs no callback from the auth path and cannot
 * disagree with it — and ten sign-ins a minute to one account is already
 * far outside what the single shared Manager and Kitchen logins do in
 * practice.
 */
@Injectable()
export class LoginAccountThrottleGuard implements CanActivate {
  constructor(
    @Inject(ThrottlerStorage)
    private readonly storage: ThrottlerStorage,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    const email = extractEmail(request.body);

    // Nothing to key on. A body with no usable email fails validation or
    // authentication anyway, and inventing a key here would only give
    // every malformed request a shared bucket to exhaust.
    if (!email) {
      return true;
    }

    const { totalHits, isBlocked } = await this.storage.increment(
      `login-account:${email}`,
      ACCOUNT_THROTTLE_TTL_MS,
      ACCOUNT_THROTTLE_LIMIT,
      ACCOUNT_BLOCK_MS,
      'login-account',
    );

    if (isBlocked || totalHits > ACCOUNT_THROTTLE_LIMIT) {
      // The same 429 the IP throttle raises. An attacker learns that
      // they are being limited, which they would work out anyway, and
      // nothing about whether the address exists — this fires
      // identically for a real account and an invented one, which is
      // what keeps it from becoming the enumeration oracle that
      // AuthService.validateUser is so careful not to be.
      throw new ThrottlerException();
    }

    return true;
  }
}

/**
 * The address being attempted, normalized so that casing and padding
 * cannot be used to open a fresh bucket for the same account.
 *
 * Read straight off the raw body rather than a validated DTO because
 * guards run before pipes: whatever arrives here is untrusted and may
 * not be a string at all.
 */
function extractEmail(body: unknown): string | null {
  if (typeof body !== 'object' || body === null) {
    return null;
  }

  const email = (body as Record<string, unknown>).email;

  if (typeof email !== 'string') {
    return null;
  }

  const normalized = email.trim().toLowerCase();

  return normalized.length > 0 ? normalized : null;
}
