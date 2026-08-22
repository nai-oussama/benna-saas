import { Module } from '@nestjs/common';
import { CustomerSessionModule } from '../customer-session/customer-session.module';
import { RealtimeModule } from '../realtime/realtime.module';
import { CustomerServerCallsController } from './customer-server-calls.controller';
import { ServerCallsController } from './server-calls.controller';
import { ServerCallsService } from './server-calls.service';

@Module({
  imports: [CustomerSessionModule, RealtimeModule],
  controllers: [ServerCallsController, CustomerServerCallsController],
  providers: [ServerCallsService],
})
export class ServerCallsModule {}
