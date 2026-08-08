import { Global, Module } from '@nestjs/common';
import { PrismaService } from './prisma.service';

/**
 * @Global() so every feature module can inject PrismaService without each
 * one re-importing PrismaModule individually. This is the one deliberate
 * exception to "explicit imports everywhere" — a shared DB client is a
 * reasonable case for it, and it avoids import boilerplate across every
 * future feature module (Restaurant, Table, Order, ...).
 */
@Global()
@Module({
  providers: [PrismaService],
  exports: [PrismaService],
})
export class PrismaModule {}
