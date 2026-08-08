import { Module } from '@nestjs/common';
import { CustomerSessionService } from './customer-session.service';

@Module({
  providers: [CustomerSessionService],
  exports: [CustomerSessionService],
})
export class CustomerSessionModule {}
