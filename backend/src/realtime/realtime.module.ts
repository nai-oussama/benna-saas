import { Module } from '@nestjs/common';
import { CustomerSessionModule } from '../customer-session/customer-session.module';
import {
  CustomerRealtimeController,
  StaffRealtimeController,
} from './realtime.controller';
import { RealtimePublisher } from './realtime.publisher';

// CustomerSessionModule for CustomerSessionGuard on the customer tickets.
@Module({
  imports: [CustomerSessionModule],
  controllers: [StaffRealtimeController, CustomerRealtimeController],
  providers: [RealtimePublisher],
  exports: [RealtimePublisher],
})
export class RealtimeModule {}
