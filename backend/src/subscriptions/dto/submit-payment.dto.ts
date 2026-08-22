import {
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

/**
 * Everything a client may say about a payment.
 *
 * The list is short on purpose, and its omissions are the security
 * property: there is no `amount`, no `currency`, no `status`, no
 * `restaurantId` and no `subscriptionId`. The amount comes from the
 * plan, the currency from config, the restaurant from the caller's own
 * token, and the status is PENDING because a receipt is evidence rather
 * than an activation. Adding any of those fields here would hand a
 * client the one lever it must never have.
 *
 * The global ValidationPipe runs with `forbidNonWhitelisted`, so a
 * request that sends `status: "APPROVED"` anyway is rejected outright
 * rather than quietly ignored — see main.ts.
 */
export class SubmitPaymentDto {
  /**
   * The reference printed on the EDahabia receipt, when there is one.
   * Optional because not every transfer produces one the payer can
   * read, and a required field they can't fill would only teach them to
   * type "none".
   *
   * Constrained to the characters references actually use: this string
   * is displayed back to an admin, so refusing angle brackets and
   * quotes here removes a whole class of injection worry from every
   * surface that renders it.
   */
  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(64)
  @Matches(/^[A-Za-z0-9][A-Za-z0-9 \-_/.]*$/, {
    message:
      'Transaction reference may contain only letters, digits, spaces and - _ / .',
  })
  transactionReference?: string;
}
