import {
  IsBoolean,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Min,
  MinLength,
} from 'class-validator';
import { IsImageUrl } from '../../common/validation/is-image-url.decorator';

// deletedAt is deliberately absent — soft delete only happens via the
// dedicated DELETE endpoint, never as a side effect of a general PATCH.
export class UpdateMenuItemDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  name?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  price?: number;

  @IsOptional()
  @IsImageUrl()
  imageUrl?: string;

  // The "availability toggle" — a staff UI just PATCHes { available: false }.
  @IsOptional()
  @IsBoolean()
  available?: boolean;

  @IsOptional()
  @IsUUID()
  categoryId?: string;
}
