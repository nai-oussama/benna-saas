import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, Restaurant } from '@prisma/client';
import { PrismaService } from '../database';
import { SubscriptionsService } from '../subscriptions/subscriptions.service';
import { CreateRestaurantDto } from './dto/create-restaurant.dto';
import { UpdateRestaurantDto } from './dto/update-restaurant.dto';

@Injectable()
export class RestaurantsService {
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

  async remove(id: string): Promise<void> {
    await this.findOneOrThrow(id);

    await this.prisma.restaurant.delete({ where: { id } });
  }
}
