import { ForbiddenException, HttpStatus } from '@nestjs/common';

/**
 * The machine-readable half of the response, carried in the `error`
 * field that AllExceptionsFilter passes through untouched (and that the
 * frontend reads back as ApiError.errorCode).
 *
 * It matters that this is distinguishable from every other 403: it is
 * the only one the sign-in screen can actually do something about, and
 * "resend the confirmation email" is the wrong offer to make about a
 * role check that failed.
 */
export const EMAIL_NOT_VERIFIED_CODE = 'EmailNotVerified';

const MESSAGE =
  'Confirm your email address before signing in. Check your inbox for the link we sent when the account was created.';

/**
 * Raised wherever an unconfirmed address blocks access — at sign-in, and
 * again at the route guard (see EmailVerifiedGuard).
 *
 * Safe to say out loud: reaching either site means the caller already
 * presented that account's password or its token, so naming the reason
 * discloses nothing they could not already establish. The endpoints that
 * *are* reachable by a stranger — registration, forgot-password, resend
 * — never raise this, and answer identically for every address.
 */
export class EmailNotVerifiedException extends ForbiddenException {
  constructor() {
    super({
      statusCode: HttpStatus.FORBIDDEN,
      message: MESSAGE,
      error: EMAIL_NOT_VERIFIED_CODE,
    });
  }
}
