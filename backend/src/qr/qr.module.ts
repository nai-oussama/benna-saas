import { Module } from '@nestjs/common';
import { CustomerSessionModule } from '../customer-session/customer-session.module';
import { QrController } from './qr.controller';
import { QrService } from './qr.service';

@Module({
  imports: [CustomerSessionModule],
  controllers: [QrController],
  providers: [QrService],
})
export class QrModule {}
