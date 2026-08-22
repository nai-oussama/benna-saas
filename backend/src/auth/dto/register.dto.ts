import {
  IsEmail,
  IsISO4217CurrencyCode,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { IsNotCommonPassword } from '../../common/validation/is-not-common-password.decorator';

/**
 * Self-service restaurant sign-up: creates the tenant and its first
 * Owner account in one step. Everything else about the restaurant
 * (address, theme, opening hours, discovery profile) is edited later
 * from the staff dashboard — registration asks for the minimum that
 * makes a usable tenant.
 */
export class RegisterDto {
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  restaurantName: string;

  /**
   * The restaurant's contact number — required, unlike every other
   * profile field, and required for a reason that isn't about contacting
   * anyone.
   *
   * It is the strongest of the business-identity signals the free trial
   * is claimed against (see business-identity.util.ts). Without it, "has
   * this business already had its 15 days?" could only be answered from
   * the Owner's email address, which costs nothing to change — and a
   * trial that renews for the price of a new email address is not a
   * trial, it's a free product.
   *
   * Loosely validated on purpose: Algerian numbers are written half a
   * dozen ways and normalization (not this regex) is what makes them
   * comparable. All this rejects is input with no phone number in it.
   */
  @IsString()
  @MinLength(8)
  @MaxLength(30)
  @Matches(/^[0-9+()\-.\s]+$/, {
    message: 'Phone number may contain only digits, spaces and + ( ) - .',
  })
  restaurantPhone: string;

  /**
   * Optional, and the second identity signal when given: name plus
   * address identifies a business whose phone number changed. Kept
   * optional because demanding a full address on a signup form costs
   * real conversions, and the phone alone already carries the check.
   */
  @IsOptional()
  @IsString()
  @MaxLength(300)
  restaurantAddress?: string;

  // ISO 4217, e.g. "USD" — never a symbol. Optional so the sign-up form
  // can stay short; DEFAULT_CURRENCY is used when omitted.
  @IsOptional()
  @IsISO4217CurrencyCode()
  currency?: string;

  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name: string;

  @IsEmail()
  email: string;

  // See CreateStaffUserDto for why 72 is the ceiling.
  @IsString()
  @MinLength(8)
  @MaxLength(72)
  @IsNotCommonPassword()
  password: string;
}
