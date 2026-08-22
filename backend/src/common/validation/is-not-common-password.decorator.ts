import {
  registerDecorator,
  ValidationArguments,
  ValidationOptions,
} from 'class-validator';

/**
 * Passwords that a length check cannot catch.
 *
 * `@MinLength(8)` is the only rule this project had, and "password",
 * "12345678" and "qwertyui" all satisfy it. Those are not hypothetical
 * choices — they are the ones that actually appear at the top of every
 * breach corpus, and they are the first things any credential-stuffing
 * list tries. A shared Manager or Kitchen login, typed once by an Owner
 * and passed around a shift, is exactly the account most likely to get
 * one of them.
 *
 * This is deliberately a short, honest list rather than a pretend
 * breach database: it catches the handful of passwords that are tried
 * first, and it does not claim to do more. NIST SP 800-63B asks for a
 * check against "commonly-used, expected, or compromised" passwords;
 * a real deployment should upgrade this to a k-anonymity lookup against
 * Have I Been Pwned, which needs a network call and a failure policy
 * this MVP has nowhere to put yet.
 *
 * Entries are stored lowercase and compared case-insensitively, because
 * "Password1" is not a meaningfully better secret than "password1".
 */
const COMMON_PASSWORDS: ReadonlySet<string> = new Set([
  '000000',
  '11111111',
  '12345678',
  '123456789',
  '1234567890',
  'abc12345',
  'admin123',
  'administrator',
  'baseball',
  'changeme',
  'dragon123',
  'football',
  'iloveyou',
  'letmein1',
  'letmein123',
  'monkey123',
  'p@ssw0rd',
  'p@ssword',
  'passw0rd',
  'password',
  'password1',
  'password12',
  'password123',
  'password1234',
  'qazwsxedc',
  'qwerty123',
  'qwertyui',
  'qwertyuiop',
  'restaurant',
  'shadow123',
  'sunshine',
  'superman',
  'trustno1',
  'welcome1',
  'welcome123',
  'whatever',
]);

/**
 * Rejects the passwords everyone tries first. Paired with the
 * `@MinLength(8)` already on every password field — this is the rule
 * length alone cannot express.
 */
export function IsNotCommonPassword(validationOptions?: ValidationOptions) {
  return function (object: object, propertyName: string): void {
    registerDecorator({
      name: 'isNotCommonPassword',
      target: object.constructor,
      propertyName,
      options: validationOptions,
      validator: {
        validate(value: unknown): boolean {
          // Only judges strings. A non-string is somebody else's error —
          // @IsString() on the same field reports it, and returning
          // false here would produce two messages for one mistake.
          if (typeof value !== 'string') {
            return true;
          }

          return !COMMON_PASSWORDS.has(value.trim().toLowerCase());
        },
        defaultMessage(args: ValidationArguments): string {
          return `${args.property} is one of the most commonly used passwords — choose something else`;
        },
      },
    });
  };
}
