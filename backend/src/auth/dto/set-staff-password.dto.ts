import { IsString, MaxLength, MinLength } from 'class-validator';
import { IsNotCommonPassword } from '../../common/validation/is-not-common-password.decorator';

/**
 * An Owner setting a password for one of their staff directly, rather
 * than mailing them a link. Deliberately carries no confirmation of the
 * actor's own password: the request is already authenticated as an Owner
 * and re-typing a password over the wire to prove it buys nothing an
 * attacker holding the token couldn't also do.
 */
export class SetStaffPasswordDto {
  @IsString()
  @MinLength(8)
  @MaxLength(72)
  @IsNotCommonPassword()
  password: string;
}
