import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Order } from '@prisma/client';
import { Throttle } from '@nestjs/throttler';
import { CurrentCustomerSession } from '../common/decorators/current-customer-session.decorator';
import { Public } from '../common/decorators/public.decorator';
import { CustomerSessionGuard } from '../common/guards/customer-session.guard';
import type { CustomerSessionPayload } from '../customer-session/customer-session.service';
import { OrdersService } from './orders.service';

// Stricter than the global default — placing an order is public,
// unauthenticated traffic and a real diner places at most a handful of
// orders per session, never dozens per minute.
const ORDER_CREATE_THROTTLE_TTL_MS = 60_000;
const ORDER_CREATE_THROTTLE_LIMIT = 10;

/**
 * Customer-facing order placement/status — "Place order, View order
 * status" from the Customer permission list. Session-scoped throughout,
 * same as Cart: every operation reads customerSessionId/restaurantId/
 * tableId off the verified cookie, never a client-supplied value.
 */
@Controller('orders')
@Public()
@UseGuards(CustomerSessionGuard)
export class CustomerOrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Throttle({
    default: {
      ttl: ORDER_CREATE_THROTTLE_TTL_MS,
      limit: ORDER_CREATE_THROTTLE_LIMIT,
    },
  })
  @Post()
  @HttpCode(HttpStatus.CREATED)
  create(
    @CurrentCustomerSession() session: CustomerSessionPayload,
  ): Promise<Order> {
    return this.ordersService.createFromCart(session);
  }

  @Get()
  findMine(
    @CurrentCustomerSession() session: CustomerSessionPayload,
  ): Promise<Order[]> {
    return this.ordersService.findAllForSession(session.sessionId);
  }

  @Get(':id')
  findOne(
    @CurrentCustomerSession() session: CustomerSessionPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<Order> {
    return this.ordersService.findOneForSession(session.sessionId, id);
  }
}
