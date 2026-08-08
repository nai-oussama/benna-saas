import { Injectable } from '@nestjs/common';
import { User } from '@prisma/client';
import { PrismaService } from '../database';

/**
 * Staff user lookups only, for now — just what AuthModule needs to
 * authenticate. Employee management (create/update/deactivate staff,
 * the Manager "Manage employees" permission) is a later feature slice
 * that will extend this service rather than duplicate it.
 */
@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  findByEmail(email: string): Promise<User | null> {
    return this.prisma.user.findUnique({ where: { email } });
  }

  findById(id: string): Promise<User | null> {
    return this.prisma.user.findUnique({ where: { id } });
  }
}
