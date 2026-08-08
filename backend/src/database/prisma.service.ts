import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { ConfigService } from '@nestjs/config';
import { AppConfig } from '../config/configuration';

/**
 * Thin wrapper around PrismaClient that hooks into the Nest application
 * lifecycle.
 *
 * - Connects explicitly on module init (fail fast if the DB is unreachable
 *   at boot, rather than on the first incoming request).
 * - Disconnects cleanly on module destroy (important for graceful shutdown
 *   in containerized/production environments — don't leak connections on
 *   SIGTERM).
 *
 * Prisma 7 removed the schema-level datasource `url` — PrismaClient now
 * requires an explicit driver adapter, constructed here from the same
 * typed config every other module reads via ConfigService.
 *
 * Business modules should inject PrismaService, never instantiate
 * PrismaClient directly — this keeps a single connection pool for the
 * whole app.
 */
@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(PrismaService.name);

  constructor(configService: ConfigService<AppConfig, true>) {
    super({
      adapter: new PrismaPg({
        connectionString: configService.get('database.url', { infer: true }),
      }),
      log:
        process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
    });
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
    this.logger.log('Database connection established');
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
    this.logger.log('Database connection closed');
  }
}
