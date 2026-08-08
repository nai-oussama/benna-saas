import {
  IsISO4217CurrencyCode,
  IsObject,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

export class CreateRestaurantDto {
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name: string;

  @IsOptional()
  @IsUrl()
  logoUrl?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  address?: string;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  phone?: string;

  @IsOptional()
  @Matches(/^#[0-9A-Fa-f]{6}$/, {
    message: 'themeColor must be a hex color, e.g. #1A2B3C',
  })
  themeColor?: string;

  // ISO 4217, e.g. "USD", "EUR" — never a symbol or locale-formatted string.
  @IsISO4217CurrencyCode()
  currency: string;

  // Free-form for MVP — no fixed schema per weekday yet. Consumers should
  // treat this as opaque display data (see documentation/database/).
  @IsOptional()
  @IsObject()
  openingHours?: Record<string, unknown>;
}
