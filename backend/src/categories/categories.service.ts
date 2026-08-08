import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Category, Prisma } from '@prisma/client';
import { PrismaService } from '../database';
import { CreateCategoryDto } from './dto/create-category.dto';
import { UpdateCategoryDto } from './dto/update-category.dto';

@Injectable()
export class CategoriesService {
  constructor(private readonly prisma: PrismaService) {}

  async create(
    restaurantId: string,
    dto: CreateCategoryDto,
  ): Promise<Category> {
    const displayOrder =
      dto.displayOrder ??
      (await this.prisma.category.count({ where: { restaurantId } }));

    try {
      return await this.prisma.category.create({
        data: { restaurantId, name: dto.name, displayOrder },
      });
    } catch (error) {
      this.rethrowIfDuplicateName(error);
    }
  }

  findAll(restaurantId: string): Promise<Category[]> {
    return this.prisma.category.findMany({
      where: { restaurantId },
      orderBy: [{ displayOrder: 'asc' }, { name: 'asc' }],
    });
  }

  // Filters by id AND restaurantId together in one query — see
  // "Multi-Tenant Isolation Strategy": never "find by id, then check
  // restaurantId after".
  async findOneOrThrow(restaurantId: string, id: string): Promise<Category> {
    const category = await this.prisma.category.findFirst({
      where: { id, restaurantId },
    });

    if (!category) {
      throw new NotFoundException(`Category ${id} not found`);
    }

    return category;
  }

  async update(
    restaurantId: string,
    id: string,
    dto: UpdateCategoryDto,
  ): Promise<Category> {
    await this.findOneOrThrow(restaurantId, id);

    try {
      return await this.prisma.category.update({ where: { id }, data: dto });
    } catch (error) {
      this.rethrowIfDuplicateName(error);
    }
  }

  async remove(restaurantId: string, id: string): Promise<void> {
    await this.findOneOrThrow(restaurantId, id);

    // Not relying solely on the DB's onDelete: Restrict — a friendly 409
    // here beats a raw foreign-key-violation error surfacing to staff.
    // Soft-deleted items don't count: a category whose only items were
    // already removed from the menu is free to delete.
    const activeItemCount = await this.prisma.menuItem.count({
      where: { categoryId: id, deletedAt: null },
    });

    if (activeItemCount > 0) {
      throw new ConflictException(
        'This category still has menu items — move or delete them first',
      );
    }

    await this.prisma.category.delete({ where: { id } });
  }

  private rethrowIfDuplicateName(error: unknown): never {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      throw new ConflictException(
        'A category with this name already exists for this restaurant',
      );
    }

    throw error;
  }
}
