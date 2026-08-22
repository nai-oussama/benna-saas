import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { RegisterDto } from '../../auth/dto/register.dto';
import { ResetPasswordDto } from '../../auth/dto/reset-password.dto';
import { SetStaffPasswordDto } from '../../auth/dto/set-staff-password.dto';
import { CreateStaffUserDto } from '../../users/dto/create-staff-user.dto';

function errorsFor(dto: object, password: string): string[] {
  const instance = plainToInstance(dto as never, {
    // Enough valid scaffolding that only the password can fail.
    restaurantName: 'Test Restaurant',
    restaurantPhone: '0555010203',
    name: 'Test Person',
    email: 'person@example.test',
    role: 'SERVER',
    token: 'a'.repeat(24),
    password,
  });

  return validateSync(instance as object)
    .filter((error) => error.property === 'password')
    .flatMap((error) => Object.values(error.constraints ?? {}));
}

const PASSWORD_DTOS = [
  ['RegisterDto', RegisterDto],
  ['ResetPasswordDto', ResetPasswordDto],
  ['SetStaffPasswordDto', SetStaffPasswordDto],
  ['CreateStaffUserDto', CreateStaffUserDto],
] as const;

describe('IsNotCommonPassword', () => {
  /**
   * The rule exists because @MinLength(8) accepts every one of these.
   * "password" is eight characters; so is "qwertyui".
   */
  describe.each(PASSWORD_DTOS)('%s', (_name, dto) => {
    it.each(['password', '12345678', 'qwertyui', 'Password123', 'P@ssw0rd'])(
      'rejects %p even though it satisfies the length rule',
      (weak) => {
        expect(weak.length).toBeGreaterThanOrEqual(8);

        const messages = errorsFor(dto, weak);

        expect(messages.join(' ')).toMatch(/commonly used/i);
      },
    );

    it('accepts a password that is not on the list', () => {
      expect(errorsFor(dto, 'Sup3r-Secret-Test-Password!')).toEqual([]);
    });
  });

  it('is case- and padding-insensitive, so trivial variants do not slip through', () => {
    expect(errorsFor(RegisterDto, '  PASSWORD  ').join(' ')).toMatch(
      /commonly used/i,
    );
  });

  it('leaves the not-a-string case to @IsString rather than double-reporting', () => {
    const messages = errorsFor(RegisterDto, 12345678 as unknown as string);

    expect(messages.join(' ')).not.toMatch(/commonly used/i);
  });
});
