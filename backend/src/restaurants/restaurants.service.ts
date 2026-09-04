import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Prisma, Restaurant } from '@prisma/client';
import { PrismaService } from '../database';
import { SubscriptionsService } from '../subscriptions/subscriptions.service';
import { CreateRestaurantDto } from './dto/create-restaurant.dto';
import { UpdateRestaurantDto } from './dto/update-restaurant.dto';

@Injectable()
export class RestaurantsService {
  private readonly logger = new Logger(RestaurantsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly subscriptions: SubscriptionsService,
  ) {}

  /**
   * Admin-provisioned restaurants (the self-service path is
   * UsersService.registerRestaurantOwner).
   *
   * The subscription is created in the same transaction and under the
   * same rules as a signup's: this restaurant gets the 15-day trial
   * unless its phone or name+address says the business has already had
   * one. An admin creating a restaurant is not a way around the trial
   * history — if it were, it would be the first thing anyone abusing the
   * trial would ask an admin for.
   */
  create(dto: CreateRestaurantDto): Promise<Restaurant> {
    return this.prisma.$transaction(async (tx) => {
      const restaurant = await tx.restaurant.create({
        data: {
          ...dto,
          // class-validator's @IsObject() only checks shape at request time;
          // Prisma's Json input type needs an explicit cast since it can't
          // structurally match an arbitrary Record<string, unknown>.
          openingHours: dto.openingHours as Prisma.InputJsonValue | undefined,
        },
      });

      await this.subscriptions.provision(tx, {
        restaurantId: restaurant.id,
        restaurantName: restaurant.name,
        phone: restaurant.phone,
        address: restaurant.address,
        // No Owner account exists yet on this path — one is created
        // afterwards from the staff page — so there is no email signal to
        // claim. The phone and address still are.
        ownerEmail: null,
      });

      return restaurant;
    });
  }

  findAll(): Promise<Restaurant[]> {
    return this.prisma.restaurant.findMany({ orderBy: { createdAt: 'asc' } });
  }

  async findOneOrThrow(id: string): Promise<Restaurant> {
    const restaurant = await this.prisma.restaurant.findUnique({
      where: { id },
    });

    if (!restaurant) {
      throw new NotFoundException(`Restaurant ${id} not found`);
    }

    return restaurant;
  }

  async update(id: string, dto: UpdateRestaurantDto): Promise<Restaurant> {
    await this.findOneOrThrow(id);

    return this.prisma.restaurant.update({
      where: { id },
      data: {
        ...dto,
        openingHours: dto.openingHours as Prisma.InputJsonValue | undefined,
      },
    });
  }

  /**
   * Removes a restaurant and everything that belongs to it.
   *
   * The orders are deleted explicitly, first, and that one extra
   * statement is the whole reason this method is not a one-liner.
   *
   * Deleting the restaurant on its own fails with
   * `order_items_menuItemId_fkey`. The path is indirect: `menu_items`
   * cascade from the restaurant, `order_items` reference `menu_items`
   * under `onDelete: Restrict`, and Restrict is checked *immediately* —
   * so it fires even though those same `order_items` were about to be
   * removed anyway by the `orders` cascade a moment later. It is a
   * statement-ordering artifact rather than a real conflict.
   *
   * Removing the orders up front resolves it: `order_items` cascade away
   * with their orders, which leaves nothing pointing at `menu_items` by
   * the time those are reached.
   *
   * Three alternatives were considered and rejected:
   *
   *   - **`onDelete: NoAction` on that FK.** The obvious fix, since
   *     NoAction defers its check to end-of-statement. Measured against
   *     a real database: still blocked. It does not work.
   *   - **`onDelete: Cascade`.** Would destroy order lines whenever any
   *     menu item is hard-deleted — ordinary menu management, not just
   *     teardown. A data-loss regression to fix an admin operation.
   *   - **`onDelete: SetNull`.** Needs `menuItemId` made nullable,
   *     changing the column's meaning for every reader, and drops the
   *     analytics link on every deletion path rather than this one.
   *
   * All three weaken a constraint that is doing its job: it still blocks
   * hard-deleting a single menu item that appears on a past order, which
   * is what it was written for (see the comment on OrderItem.menuItem).
   *
   * No new policy is invented here. `Restaurant.orders` is already
   * `onDelete: Cascade`, so the schema has long since decided that
   * removing a restaurant destroys its order history; this only performs
   * that in an order Postgres can execute. The count is logged first
   * because financial history disappearing deserves better than silence
   * — and because this route is irreversible: there is no `deletedAt` on
   * Restaurant, so nothing here is recoverable afterwards.
   */
  async remove(id: string): Promise<void> {
    const restaurant = await this.findOneOrThrow(id);

    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.order.deleteMany({
        where: { restaurantId: id },
      });

      if (count > 0) {
        this.logger.warn(
          `Deleting restaurant ${id} (${restaurant.name}) destroyed ${count} ` +
            `order(s) and their line items. This is not recoverable.`,
        );
      }

      await tx.restaurant.delete({ where: { id } });
    });

    this.logger.log(`Restaurant deleted: ${id} (${restaurant.name})`);
  }
}
