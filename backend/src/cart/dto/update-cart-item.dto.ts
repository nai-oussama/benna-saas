import {
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

// Sets quantity/notes to an absolute value — unlike AddCartItemDto's
// quantity, which increments. Removing an item entirely is the dedicated
// DELETE endpoint, not "PATCH quantity to 0".
export class UpdateCartItemDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(99)
  quantity?: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}
