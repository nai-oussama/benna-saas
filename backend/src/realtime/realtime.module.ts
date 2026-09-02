import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { CustomerSessionModule } from '../customer-session/customer-session.module';
import { RealtimeGateway } from './realtime.gateway';

// Imports AuthModule for StaffTokenVerifier — the gateway authorizes a
// staff subscribe with exactly the same check the REST path uses, rather
// than its own copy of it.
@Module({
  imports: [AuthModule, CustomerSessionModule],
  providers: [RealtimeGateway],
  exports: [RealtimeGateway],
})
export class RealtimeModule {}
