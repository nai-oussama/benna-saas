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

// Every field optional for PATCH semantics — deliberately not
// @nestjs/mapped-types' PartialType to avoid pulling in an extra
// dependency for six fields; keep the two DTOs in sync by hand.
export class UpdateRestaurantDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name?: string;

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

  @IsOptional()
  @IsISO4217CurrencyCode()
  currency?: string;

  @IsOptional()
  @IsObject()
  openingHours?: Record<string, unknown>;
}
