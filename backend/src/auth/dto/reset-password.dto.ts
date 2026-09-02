import { IsString, MaxLength, MinLength } from 'class-validator';
import { IsNotCommonPassword } from '../../common/validation/is-not-common-password.decorator';

/**
 * No token field any more. Supabase's recovery link establishes a real
 * session in the browser before this endpoint is reached, so the proof
 * of mailbox control arrives in the Authorization header — see
 * AuthController.resetPassword. All that is left to send is the new
 * password.
 */
export class ResetPasswordDto {
  // Same 8..72 window as every other password field in the app — see
  // CreateStaffUserDto for why 72 is the ceiling.
  @IsString()
  @MinLength(8)
  @MaxLength(72)
  @IsNotCommonPassword()
  password: string;
}
