import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, Restaurant } from '@prisma/client';
import { PrismaService } from '../database';
import { CreateRestaurantDto } from './dto/create-restaurant.dto';
import { UpdateRestaurantDto } from './dto/update-restaurant.dto';

@Injectable()
export class RestaurantsService {
  constructor(private readonly prisma: PrismaService) {}

  create(dto: CreateRestaurantDto): Promise<Restaurant> {
    return this.prisma.restaurant.create({
      data: {
        ...dto,
        // class-validator's @IsObject() only checks shape at request time;
        // Prisma's Json input type needs an explicit cast since it can't
        // structurally match an arbitrary Record<string, unknown>.
        openingHours: dto.openingHours as Prisma.InputJsonValue | undefined,
      },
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
