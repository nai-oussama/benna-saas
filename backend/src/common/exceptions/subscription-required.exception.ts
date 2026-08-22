import { HttpException, HttpStatus } from '@nestjs/common';

/**
 * The machine-readable half of the response, in the `error` field
 * AllExceptionsFilter passes through untouched — the same contract as
 * EMAIL_NOT_VERIFIED_CODE. The frontend keys off this to send the user
 * to the subscription page instead of showing a generic failure toast,
 * which is the one useful thing to do about it.
 */
export const SUBSCRIPTION_REQUIRED_CODE = 'SubscriptionRequired';

/**
 * Raised when a restaurant's trial has run out (or its paid period has,
 * or it has been suspended) and it tries to use a paid feature.
 *
 * 402 Payment Required, not 403. The distinction is worth making
 * precisely because 402 is otherwise rare: 403 means "you may not", and
 * would be indistinguishable from a role check the user can do nothing
 * about, while this is "your restaurant may, once it pays" — a state the
 * caller can actually leave, from a page we can name.
 *
 * Nothing is deleted or hidden when this fires. The restaurant's menu,
 * orders and history all stay exactly where they were; the API simply
 * stops acting on them until the subscription is current again.
 */
export class SubscriptionRequiredException extends HttpException {
  constructor(message: string) {
    super(
      {
        statusCode: HttpStatus.PAYMENT_REQUIRED,
        message,
        error: SUBSCRIPTION_REQUIRED_CODE,
      },
      HttpStatus.PAYMENT_REQUIRED,
    );
  }
}
