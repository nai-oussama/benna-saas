import { Module } from '@nestjs/common';
import { CustomerSessionModule } from '../customer-session/customer-session.module';
import { RealtimeModule } from '../realtime/realtime.module';
import { SubscriptionsModule } from '../subscriptions/subscriptions.module';
import { CustomerOrdersController } from './customer-orders.controller';
import { DeliveryOrdersController } from './delivery-orders.controller';
import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';

@Module({
  imports: [CustomerSessionModule, RealtimeModule, SubscriptionsModule],
  controllers: [
    OrdersController,
    CustomerOrdersController,
    DeliveryOrdersController,
  ],
  providers: [OrdersService],
})
export class OrdersModule {}
