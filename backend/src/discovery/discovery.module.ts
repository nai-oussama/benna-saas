import { Module } from '@nestjs/common';
import { MenuModule } from '../menu/menu.module';
import { DiscoveryController } from './discovery.controller';
import { DiscoveryService } from './discovery.service';

@Module({
  // MenuService is reused verbatim for the profile's menu preview — the
  // "available, non-deleted items grouped by category" rules must not be
  // reimplemented here or the public preview would drift from what a
  // customer sees after scanning.
  imports: [MenuModule],
  controllers: [DiscoveryController],
  providers: [DiscoveryService],
})
export class DiscoveryModule {}
