import {
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class AddCartItemDto {
  @IsUUID()
  menuItemId: string;

  // Adding an item already in the cart increments its existing quantity
  // by this amount rather than creating a second line (see
  // @@unique([customerSessionId, menuItemId]) in the schema).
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
