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

export class CreateMenuItemDto {
  @IsString()
  @MinLength(1)
  name: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  price: number;

  @IsOptional()
  @IsImageUrl()
  imageUrl?: string;

  // Defaults to true (in stock) — omit unless creating an item that
  // starts out unavailable.
  @IsOptional()
  @IsBoolean()
  available?: boolean;

  @IsUUID()
  categoryId: string;
}
