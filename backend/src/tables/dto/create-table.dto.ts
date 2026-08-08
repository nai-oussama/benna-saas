import { IsString, MaxLength, MinLength } from 'class-validator';

export class CreateTableDto {
  // A label, not necessarily numeric ("Patio 3", "12") — kept as a
  // free-form string per PROJECT_REQUIREMENTS.md's "Table Number" field.
  @IsString()
  @MinLength(1)
  @MaxLength(20)
  tableNumber: string;
}
