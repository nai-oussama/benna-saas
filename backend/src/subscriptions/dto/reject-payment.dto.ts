import { IsString, MaxLength, MinLength } from 'class-validator';

/**
 * Why a payment was refused.
 *
 * Mandatory, and with a floor on its length, because the Owner reads
 * this and has to be able to act on it: "unreadable screenshot", "amount
 * short by 500 DZD" and "no transfer received" call for three different
 * fixes, and "no" on its own calls for a support ticket. A one-character
 * reason would satisfy a required field while defeating the point.
 */
export class RejectPaymentDto {
  @IsString()
  @MinLength(5, {
    message: 'Give the owner a usable reason (at least 5 characters).',
  })
  @MaxLength(500)
  reason: string;
}
