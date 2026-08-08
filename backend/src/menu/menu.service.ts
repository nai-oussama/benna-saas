import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../database';

export interface PublicMenuItem {
  id: string;
  name: string;
  description: string | null;
  // Prisma.Decimal — serializes to a numeric string in JSON responses,
  // never a native float (see schema docs on why price is Decimal).
  price: Prisma.Decimal;
  imageUrl: string | null;
}

export interface PublicMenuCategory {
  id: string;
  name: string;
  items: PublicMenuItem[];
}

@Injectable()
export class MenuService {
  constructor(private readonly prisma: PrismaService) {}

  // Customer-facing browsing view: only available, non-soft-deleted items,
  // grouped under their category, categories without any matching items
  // hidden entirely (unlike the staff-facing CategoriesService.findAll,
  // which shows every category regardless of contents).
  async getMenu(
    restaurantId: string,
    search?: string,
  ): Promise<PublicMenuCategory[]> {
    const trimmedSearch = search?.trim();

    const categories = await this.prisma.category.findMany({
      where: { restaurantId },
      orderBy: [{ displayOrder: 'asc' }, { name: 'asc' }],
      include: {
        menuItems: {
          where: {
            deletedAt: null,
            available: true,
            ...(trimmedSearch
              ? {
                  OR: [
                    { name: { contains: trimmedSearch, mode: 'insensitive' } },
                    {
                      description: {
                        contains: trimmedSearch,
                        mode: 'insensitive',
                      },
                    },
                  ],
                }
              : {}),
          },
          orderBy: { name: 'asc' },
        },
      },
    });

    return categories
      .filter((category) => category.menuItems.length > 0)
      .map((category) => ({
        id: category.id,
        name: category.name,
        items: category.menuItems.map((item) => ({
          id: item.id,
          name: item.name,
          description: item.description,
          price: item.price,
          imageUrl: item.imageUrl,
        })),
      }));
  }
}
