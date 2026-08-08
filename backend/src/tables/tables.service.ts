import { randomUUID } from 'node:crypto';
import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, Table } from '@prisma/client';
import { PrismaService } from '../database';
import { CreateTableDto } from './dto/create-table.dto';
import { UpdateTableDto } from './dto/update-table.dto';

@Injectable()
export class TablesService {
  constructor(private readonly prisma: PrismaService) {}

  async create(restaurantId: string, dto: CreateTableDto): Promise<Table> {
    try {
      return await this.prisma.table.create({
        data: { restaurantId, tableNumber: dto.tableNumber },
      });
    } catch (error) {
      this.rethrowIfDuplicateTableNumber(error);
    }
  }

  findAll(restaurantId: string): Promise<Table[]> {
    return this.prisma.table.findMany({
      where: { restaurantId },
      orderBy: { createdAt: 'asc' },
    });
  }

  // Filters by id AND restaurantId together in one query — the exact
  // pattern every tenant-scoped lookup must use (see "Multi-Tenant
  // Isolation Strategy"), not "find by id, then check restaurantId after".
  async findOneOrThrow(restaurantId: string, id: string): Promise<Table> {
    const table = await this.prisma.table.findFirst({
      where: { id, restaurantId },
    });

    if (!table) {
      throw new NotFoundException(`Table ${id} not found`);
    }

    return table;
  }

  async update(
    restaurantId: string,
    id: string,
    dto: UpdateTableDto,
  ): Promise<Table> {
    await this.findOneOrThrow(restaurantId, id);

    try {
      return await this.prisma.table.update({ where: { id }, data: dto });
    } catch (error) {
      this.rethrowIfDuplicateTableNumber(error);
    }
  }

  async remove(restaurantId: string, id: string): Promise<void> {
    await this.findOneOrThrow(restaurantId, id);

    await this.prisma.table.delete({ where: { id } });
  }

  // Regenerating replaces the token outright — the old one stops
  // resolving immediately because lookups are by exact match (see "QR
  // Token Security"). There's no rotation history to preserve.
  async regenerateQrToken(restaurantId: string, id: string): Promise<Table> {
    await this.findOneOrThrow(restaurantId, id);

    return this.prisma.table.update({
      where: { id },
      data: { qrToken: randomUUID() },
    });
  }

  private rethrowIfDuplicateTableNumber(error: unknown): never {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      throw new ConflictException(
        'A table with this number already exists for this restaurant',
      );
    }

    throw error;
  }
}
