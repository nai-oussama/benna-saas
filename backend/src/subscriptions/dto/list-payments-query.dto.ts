import { PaymentStatus } from '@prisma/client';
import { IsEnum, IsOptional } from 'class-validator';

/** The admin queue's only filter. Omitted means "every payment". */
export class ListPaymentsQueryDto {
  @IsOptional()
  @IsEnum(PaymentStatus)
  status?: PaymentStatus;
}
