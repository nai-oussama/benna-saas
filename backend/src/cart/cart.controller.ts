import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { CartItem } from '@prisma/client';
import { Throttle } from '@nestjs/throttler';
import { CurrentCustomerSession } from '../common/decorators/current-customer-session.decorator';
import { Public } from '../common/decorators/public.decorator';
import { CustomerSessionGuard } from '../common/guards/customer-session.guard';
import type { CustomerSessionPayload } from '../customer-session/customer-session.service';
import { CartService } from './cart.service';
import type { CartSummary } from './cart.service';
import { AddCartItemDto } from './dto/add-cart-item.dto';
import { UpdateCartItemDto } from './dto/update-cart-item.dto';

// Stricter than the global default — this is public, unauthenticated
// traffic, and cart mutations have no legitimate reason to be called at
// a high rate from one IP (see qr.controller.ts for the same reasoning
// applied to the scan endpoint).
const CART_MUTATION_THROTTLE_TTL_MS = 60_000;
const CART_MUTATION_THROTTLE_LIMIT = 60;

/**
 * Customer-facing cart — "Add items, Remove items, Increase/decrease
 * quantity" from the Customer permission list. Session-scoped throughout:
 * every operation reads customerSessionId off the verified cookie
 * (CustomerSessionGuard), never a client-supplied identifier, so one
 * session can never see or mutate another's cart.
 */
@Controller('cart')
@Public()
@UseGuards(CustomerSessionGuard)
export class CartController {
  constructor(private readonly cartService: CartService) {}

  @Get()
  getCart(
    @CurrentCustomerSession() session: CustomerSessionPayload,
  ): Promise<CartSummary> {
    return this.cartService.getCart(session.sessionId);
  }

  @Throttle({
    default: {
      ttl: CART_MUTATION_THROTTLE_TTL_MS,
      limit: CART_MUTATION_THROTTLE_LIMIT,
    },
  })
  @Post('items')
  addItem(
    @CurrentCustomerSession() session: CustomerSessionPayload,
    @Body() dto: AddCartItemDto,
  ): Promise<CartItem> {
    return this.cartService.addItem(session, dto);
  }

  @Throttle({
    default: {
      ttl: CART_MUTATION_THROTTLE_TTL_MS,
      limit: CART_MUTATION_THROTTLE_LIMIT,
    },
  })
  @Patch('items/:id')
  updateItem(
    @CurrentCustomerSession() session: CustomerSessionPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCartItemDto,
  ): Promise<CartItem> {
    return this.cartService.updateItem(session.sessionId, id, dto);
  }

  @Throttle({
    default: {
      ttl: CART_MUTATION_THROTTLE_TTL_MS,
      limit: CART_MUTATION_THROTTLE_LIMIT,
    },
  })
  @Delete('items/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  removeItem(
    @CurrentCustomerSession() session: CustomerSessionPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    return this.cartService.removeItem(session.sessionId, id);
  }
}
