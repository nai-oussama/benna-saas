import { IsInt, IsOptional, IsString, Min, MinLength } from 'class-validator';

export class CreateCategoryDto {
  @IsString()
  @MinLength(1)
  name: string;

  // Omitted -> service appends it at the end of the restaurant's current
  // category list. No dedicated reorder endpoint for MVP — see schema docs.
  @IsOptional()
  @IsInt()
  @Min(0)
  displayOrder?: number;
}
