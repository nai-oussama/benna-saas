import { IsString, MaxLength, MinLength } from 'class-validator';
import { IsNotCommonPassword } from '../../common/validation/is-not-common-password.decorator';

export class ResetPasswordDto {
  @IsString()
  @MinLength(20)
  @MaxLength(200)
  token: string;

  // Same 8..72 window as every other password field in the app — see
  // CreateStaffUserDto for why 72 is the ceiling.
  @IsString()
  @MinLength(8)
  @MaxLength(72)
  @IsNotCommonPassword()
  password: string;
}
