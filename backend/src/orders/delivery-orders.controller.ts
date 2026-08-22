import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Order } from '@prisma/client';
import { Public } from '../common/decorators/public.decorator';
import { CreateDeliveryOrderDto } from './dto/create-delivery-order.dto';
import { OrdersService } from './orders.service';

// Matched to the dine-in order endpoint rather than set tighter. This one
// is reachable without even a QR-scan session, which argues for less — but
// the budget is per IP, and behind carrier-grade NAT or a café's wifi that
// IP is shared by everyone on it. A limit low enough to stop one abuser is
// low enough to stop a street's worth of real customers, and each request
// still writes only one order.
const DELIVERY_ORDER_THROTTLE_TTL_MS = 60_000;
const DELIVERY_ORDER_THROTTLE_LIMIT = 10;

/**
 * Placing a delivery order from the public listing — no QR scan, no
 * session, no account, which is the whole point: a browser who liked
 * what they saw on /restaurants/:id can order without walking in.
 *
 * Mounted under the `discover` prefix rather than
 * `/restaurants/:restaurantId/...` on purpose. That path is the staff CRUD
 * surface where every route is tenant-scoped, and a @Public() route in the
 * middle of it is exactly the thing that later gets "secured" by accident
 * — or worse, left open by accident. Every unauthenticated route in this
 * app lives under `discover`; see DiscoveryController.
 *
 * Only creation is public. There is deliberately no public GET: an order
 * carries the customer's name, phone and home address, and a bare UUID in
 * a URL is not an authentication mechanism worth putting those behind.
 */
@Controller('discover/restaurants/:restaurantId/delivery-orders')
export class DeliveryOrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Public()
  @Throttle({
    default: {
      ttl: DELIVERY_ORDER_THROTTLE_TTL_MS,
      limit: DELIVERY_ORDER_THROTTLE_LIMIT,
    },
  })
  @Post()
  @HttpCode(HttpStatus.CREATED)
  create(
    @Param('restaurantId', ParseUUIDPipe) restaurantId: string,
    @Body() dto: CreateDeliveryOrderDto,
  ): Promise<Order> {
    return this.ordersService.createDeliveryOrder(restaurantId, dto);
  }
}
