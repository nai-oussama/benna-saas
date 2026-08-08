import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

// tableNumber is the only client-editable field. `status` and `qrToken`
// are deliberately absent: status is derived from order state (Phase 3),
// and qrToken only ever changes via the dedicated regenerate endpoint —
// neither should be settable through a generic PATCH body.
export class UpdateTableDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(20)
  tableNumber?: string;
}
