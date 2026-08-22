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

export class CreateRestaurantDto {
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name: string;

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

  // ISO 4217, e.g. "USD", "EUR" — never a symbol or locale-formatted string.
  @IsISO4217CurrencyCode()
  currency: string;

  // Free-form for MVP — no fixed schema per weekday yet. Consumers should
  // treat this as opaque display data (see documentation/database/).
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

  // Latitude/longitude are only useful as a pair — a lone coordinate can't
  // place anything on a map, so DiscoveryService treats a half-filled pair
  // exactly like no location at all rather than guessing the missing half.
  @IsOptional()
  @IsLatitude()
  latitude?: number;

  @IsOptional()
  @IsLongitude()
  longitude?: number;

  // The restaurant's own call: true advertises delivery on the public
  // listing, false (the default) lists it as showcase-only — menu and
  // ratings browsable, no delivery promised. Never inferred from anything
  // else; a restaurant that hasn't said so isn't claimed to deliver.
  @IsOptional()
  @IsBoolean()
  deliveryEnabled?: boolean;
}
