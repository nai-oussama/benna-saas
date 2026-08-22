import { Module } from '@nestjs/common';
import { CustomerSessionModule } from '../customer-session/customer-session.module';
import { SubscriptionsModule } from '../subscriptions/subscriptions.module';
import { QrController } from './qr.controller';
import { QrService } from './qr.service';

@Module({
  imports: [CustomerSessionModule, SubscriptionsModule],
  controllers: [QrController],
  providers: [QrService],
})
export class QrModule {}
