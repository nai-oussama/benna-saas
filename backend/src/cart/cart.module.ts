import { Module } from '@nestjs/common';
import { CustomerSessionModule } from '../customer-session/customer-session.module';
import { CartController } from './cart.controller';
import { CartService } from './cart.service';

@Module({
  imports: [CustomerSessionModule],
  controllers: [CartController],
  providers: [CartService],
})
export class CartModule {}
