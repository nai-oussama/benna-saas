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
import { CurrentCustomerSession } from '../common/decorators/current-customer-session.decorator';
import { Public } from '../common/decorators/public.decorator';
import { CustomerSessionGuard } from '../common/guards/customer-session.guard';
import type { CustomerSessionPayload } from '../customer-session/customer-session.service';
import { CartService } from './cart.service';
import type { CartSummary } from './cart.service';
import { AddCartItemDto } from './dto/add-cart-item.dto';
import { UpdateCartItemDto } from './dto/update-cart-item.dto';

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

  @Post('items')
  addItem(
    @CurrentCustomerSession() session: CustomerSessionPayload,
    @Body() dto: AddCartItemDto,
  ): Promise<CartItem> {
    return this.cartService.addItem(session, dto);
  }

  @Patch('items/:id')
  updateItem(
    @CurrentCustomerSession() session: CustomerSessionPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCartItemDto,
  ): Promise<CartItem> {
    return this.cartService.updateItem(session.sessionId, id, dto);
  }

  @Delete('items/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  removeItem(
    @CurrentCustomerSession() session: CustomerSessionPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    return this.cartService.removeItem(session.sessionId, id);
  }
}
