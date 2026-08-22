import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

/**
 * Why an admin switched a restaurant off (or back on). Optional, unlike
 * a payment rejection: suspension is an internal action recorded for the
 * audit trail, not a message the Owner is waiting to read.
 */
export class SuspendSubscriptionDto {
  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason?: string;
}
