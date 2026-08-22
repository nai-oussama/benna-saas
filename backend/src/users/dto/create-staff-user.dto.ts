import { StaffRole } from '@prisma/client';
import { IsEmail, IsIn, IsString, MaxLength, MinLength } from 'class-validator';
import { IsNotCommonPassword } from '../../common/validation/is-not-common-password.decorator';

/**
 * The only roles a restaurant can hand out to its own hall staff.
 * OWNER and SYSTEM_ADMIN are deliberately absent: an Owner account is
 * created once, by registration (see AuthService.register), and
 * SYSTEM_ADMIN is provisioned out-of-band — allowing either here would
 * turn "add an employee" into a privilege-escalation path.
 *
 * MANAGER and KITCHEN_STAFF may each be handed out once per restaurant;
 * SERVER as many times as there are waiting staff (see staff-roles.ts).
 */
export const ASSIGNABLE_STAFF_ROLES = [
  StaffRole.MANAGER,
  StaffRole.SERVER,
  StaffRole.KITCHEN_STAFF,
] as const;

export type AssignableStaffRole = (typeof ASSIGNABLE_STAFF_ROLES)[number];

export class CreateStaffUserDto {
  @IsEmail()
  email: string;

  // bcrypt silently truncates past 72 bytes, so reject longer input
  // outright rather than accept a password that isn't fully checked.
  @IsString()
  @MinLength(8)
  @MaxLength(72)
  @IsNotCommonPassword()
  password: string;

  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name: string;

  @IsIn(ASSIGNABLE_STAFF_ROLES)
  role: AssignableStaffRole;
}
