import { Module } from '@nestjs/common';
import { CustomerSessionModule } from '../customer-session/customer-session.module';
import { MenuController } from './menu.controller';
import { MenuService } from './menu.service';

@Module({
  imports: [CustomerSessionModule],
  controllers: [MenuController],
  providers: [MenuService],
})
export class MenuModule {}
