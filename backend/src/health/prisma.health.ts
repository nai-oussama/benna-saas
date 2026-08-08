import { Injectable } from '@nestjs/common';
import {
  HealthIndicatorResult,
  HealthIndicatorService,
} from '@nestjs/terminus';
import { PrismaService } from '../database';

/**
 * Verifies the database is actually reachable, not just that the process
 * is running. A liveness check that only confirms "the Node process is
 * up" is close to useless in production — the DB connection is the thing
 * most likely to fail independently of the app process.
 */
@Injectable()
export class PrismaHealthIndicator {
  constructor(
    private readonly prisma: PrismaService,
    private readonly healthIndicatorService: HealthIndicatorService,
  ) {}

  async isHealthy(key: string): Promise<HealthIndicatorResult> {
    const indicator = this.healthIndicatorService.check(key);

    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return indicator.up();
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Unknown database error';
      return indicator.down({ message });
    }
  }
}
