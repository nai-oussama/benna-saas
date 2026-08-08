import { Injectable, NotFoundException } from '@nestjs/common';
import { MenuItem } from '@prisma/client';
import { PrismaService } from '../database';
import { CreateMenuItemDto } from './dto/create-menu-item.dto';
import { UpdateMenuItemDto } from './dto/update-menu-item.dto';

@Injectable()
export class MenuItemsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(
    restaurantId: string,
    dto: CreateMenuItemDto,
  ): Promise<MenuItem> {
    await this.assertCategoryBelongsToRestaurant(restaurantId, dto.categoryId);

    return this.prisma.menuItem.create({
      data: {
        restaurantId,
        categoryId: dto.categoryId,
        name: dto.name,
        description: dto.description,
        price: dto.price,
        imageUrl: dto.imageUrl,
        available: dto.available ?? true,
      },
    });
  }

  // Soft-deleted items are excluded — they only still exist for
  // historical OrderItem display (Phase 3), not for staff browsing.
  findAll(restaurantId: string): Promise<MenuItem[]> {
    return this.prisma.menuItem.findMany({
      where: { restaurantId, deletedAt: null },
      orderBy: { name: 'asc' },
    });
  }

  // Filters by id AND restaurantId together in one query — see
  // "Multi-Tenant Isolation Strategy". A soft-deleted item 404s here too,
  // same as a nonexistent one: it behaves like "not found" for day-to-day
  // staff use even though the row still exists in the DB.
  async findOneOrThrow(restaurantId: string, id: string): Promise<MenuItem> {
    const menuItem = await this.prisma.menuItem.findFirst({
      where: { id, restaurantId, deletedAt: null },
    });

    if (!menuItem) {
      throw new NotFoundException(`Menu item ${id} not found`);
    }

    return menuItem;
  }

  async update(
    restaurantId: string,
    id: string,
    dto: UpdateMenuItemDto,
  ): Promise<MenuItem> {
    await this.findOneOrThrow(restaurantId, id);

    if (dto.categoryId) {
      await this.assertCategoryBelongsToRestaurant(
        restaurantId,
        dto.categoryId,
      );
    }

    // Prisma ignores `undefined` fields in `data` — this is a genuine
    // partial update, not "set everything the DTO happens to have".
    return this.prisma.menuItem.update({
      where: { id },
      data: {
        name: dto.name,
        description: dto.description,
        price: dto.price,
        imageUrl: dto.imageUrl,
        available: dto.available,
        categoryId: dto.categoryId,
      },
    });
  }

  // Soft delete only — see "Menu Items" in PROJECT_REQUIREMENTS.md. The
  // row is never hard-deleted so historical orders can still resolve it.
  async remove(restaurantId: string, id: string): Promise<void> {
    await this.findOneOrThrow(restaurantId, id);

    await this.prisma.menuItem.update({
      where: { id },
      data: { deletedAt: new Date() },
    });
  }

  private async assertCategoryBelongsToRestaurant(
    restaurantId: string,
    categoryId: string,
  ): Promise<void> {
    const category = await this.prisma.category.findFirst({
      where: { id: categoryId, restaurantId },
    });

    if (!category) {
      throw new NotFoundException(`Category ${categoryId} not found`);
    }
  }
}
