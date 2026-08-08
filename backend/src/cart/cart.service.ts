import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CartItem, Prisma } from '@prisma/client';
import { CustomerSessionPayload } from '../customer-session/customer-session.service';
import { PrismaService } from '../database';
import { AddCartItemDto } from './dto/add-cart-item.dto';
import { UpdateCartItemDto } from './dto/update-cart-item.dto';

export interface CartItemView {
  id: string;
  menuItemId: string;
  name: string;
  price: Prisma.Decimal;
  imageUrl: string | null;
  quantity: number;
  notes: string | null;
  lineTotal: Prisma.Decimal;
  // False if the item has since become unavailable or been removed from
  // the menu — the row stays in the cart either way (see schema docs);
  // Phase 3's order placement is what actually rejects on this.
  available: boolean;
}

export interface CartSummary {
  items: CartItemView[];
  totalPrice: Prisma.Decimal;
  itemCount: number;
}

@Injectable()
export class CartService {
  constructor(private readonly prisma: PrismaService) {}

  async getCart(customerSessionId: string): Promise<CartSummary> {
    const cartItems = await this.prisma.cartItem.findMany({
      where: { customerSessionId },
      include: { menuItem: true },
      orderBy: { createdAt: 'asc' },
    });

    let totalPrice = new Prisma.Decimal(0);
    let itemCount = 0;

    const items: CartItemView[] = cartItems.map((cartItem) => {
      const lineTotal = cartItem.menuItem.price.times(cartItem.quantity);
      // Decimal arithmetic throughout — never native +/* on values derived
      // from a currency field (see schema docs on why price is Decimal).
      totalPrice = totalPrice.plus(lineTotal);
      itemCount += cartItem.quantity;

      return {
        id: cartItem.id,
        menuItemId: cartItem.menuItemId,
        name: cartItem.menuItem.name,
        price: cartItem.menuItem.price,
        imageUrl: cartItem.menuItem.imageUrl,
        quantity: cartItem.quantity,
        notes: cartItem.notes,
        lineTotal,
        available:
          cartItem.menuItem.available && cartItem.menuItem.deletedAt === null,
      };
    });

    return { items, totalPrice, itemCount };
  }

  async addItem(
    session: CustomerSessionPayload,
    dto: AddCartItemDto,
  ): Promise<CartItem> {
    // Scoped to the session's own restaurant — a menuItemId copied from a
    // different restaurant's page must fail exactly like a nonexistent
    // one, never silently add someone else's item to this cart.
    const menuItem = await this.prisma.menuItem.findFirst({
      where: {
        id: dto.menuItemId,
        restaurantId: session.restaurantId,
        deletedAt: null,
      },
    });

    if (!menuItem) {
      throw new NotFoundException(`Menu item ${dto.menuItemId} not found`);
    }

    if (!menuItem.available) {
      throw new ConflictException('This item is currently unavailable');
    }

    const quantity = dto.quantity ?? 1;

    // Upsert on the (session, menuItem) unique pair: re-adding an item
    // already in the cart increments its quantity instead of creating a
    // duplicate line. `notes: dto.notes` only overwrites when provided —
    // Prisma ignores `undefined` fields in `update`, so a bare "+1" tap
    // that doesn't resend notes can't accidentally blank them out.
    return this.prisma.cartItem.upsert({
      where: {
        customerSessionId_menuItemId: {
          customerSessionId: session.sessionId,
          menuItemId: dto.menuItemId,
        },
      },
      create: {
        customerSessionId: session.sessionId,
        restaurantId: session.restaurantId,
        menuItemId: dto.menuItemId,
        quantity,
        notes: dto.notes,
      },
      update: {
        quantity: { increment: quantity },
        notes: dto.notes,
      },
    });
  }

  async updateItem(
    customerSessionId: string,
    id: string,
    dto: UpdateCartItemDto,
  ): Promise<CartItem> {
    await this.findOwnItemOrThrow(customerSessionId, id);

    return this.prisma.cartItem.update({
      where: { id },
      data: { quantity: dto.quantity, notes: dto.notes },
    });
  }

  async removeItem(customerSessionId: string, id: string): Promise<void> {
    await this.findOwnItemOrThrow(customerSessionId, id);

    await this.prisma.cartItem.delete({ where: { id } });
  }

  // Filters by id AND customerSessionId together in one query — the same
  // "never find by id alone" discipline as staff tenant-scoping, applied
  // to the customer's session instead of a restaurantId.
  private async findOwnItemOrThrow(
    customerSessionId: string,
    id: string,
  ): Promise<CartItem> {
    const item = await this.prisma.cartItem.findFirst({
      where: { id, customerSessionId },
    });

    if (!item) {
      throw new NotFoundException(`Cart item ${id} not found`);
    }

    return item;
  }
}
