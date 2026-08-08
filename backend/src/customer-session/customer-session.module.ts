import { Module } from '@nestjs/common';
import { CustomerSessionGuard } from '../common/guards/customer-session.guard';
import { CustomerSessionService } from './customer-session.service';

@Module({
  providers: [CustomerSessionService, CustomerSessionGuard],
  exports: [CustomerSessionService, CustomerSessionGuard],
})
export class CustomerSessionModule {}
