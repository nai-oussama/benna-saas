import { Module } from '@nestjs/common';
import { CustomerSessionModule } from '../customer-session/customer-session.module';
import { MenuController } from './menu.controller';
import { MenuService } from './menu.service';

@Module({
  imports: [CustomerSessionModule],
  controllers: [MenuController],
  providers: [MenuService],
  // Exported for DiscoveryModule's public restaurant profile, which shows
  // the same menu projection without a customer session.
  exports: [MenuService],
})
export class MenuModule {}
