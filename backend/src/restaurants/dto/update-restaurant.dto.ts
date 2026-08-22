import {
  IsBoolean,
  IsISO4217CurrencyCode,
  IsLatitude,
  IsLongitude,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { IsImageUrl } from '../../common/validation/is-image-url.decorator';

// Every field optional for PATCH semantics — deliberately not
// @nestjs/mapped-types' PartialType to avoid pulling in an extra
// dependency for a handful of fields; keep the two DTOs in sync by hand.
export class UpdateRestaurantDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name?: string;

  @IsOptional()
  @IsImageUrl()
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

  // --- Public discovery profile (see DiscoveryService) ---

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  cuisine?: string;

  @IsOptional()
  @IsImageUrl()
  coverImageUrl?: string;

  @IsOptional()
  @IsLatitude()
  latitude?: number;

  @IsOptional()
  @IsLongitude()
  longitude?: number;

  // See CreateRestaurantDto: the restaurant's own delivery-vs-showcase
  // choice, never inferred.
  @IsOptional()
  @IsBoolean()
  deliveryEnabled?: boolean;
}
