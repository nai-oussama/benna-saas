import { Injectable, Logger } from '@nestjs/common';
import {
  HealthIndicatorResult,
  HealthIndicatorService,
} from '@nestjs/terminus';
import { PrismaService } from '../database';

/**
 * What a failing check tells the caller. Deliberately a fixed string.
 *
 * The driver's own message is far more specific — "Can't reach database
 * server at `db-prod.internal:5432`", or an authentication failure that
 * names the role — and /health is @Public() and @SkipThrottle(), so
 * returning it publishes internal hostnames, ports and usernames to
 * anyone who asks, at whatever rate they like, precisely when the system
 * is already in trouble.
 *
 * Nobody entitled to that detail reads it here. A load balancer needs
 * the status code; an engineer needs the log, which still has the whole
 * error.
 */
const GENERIC_FAILURE_MESSAGE = 'Database is not reachable';

/**
 * Verifies the database is actually reachable, not just that the process
 * is running. A liveness check that only confirms "the Node process is
 * up" is close to useless in production — the DB connection is the thing
 * most likely to fail independently of the app process.
 */
@Injectable()
export class PrismaHealthIndicator {
  private readonly logger = new Logger(PrismaHealthIndicator.name);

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
      // Full detail server-side, where the people who can act on it are.
      this.logger.error(
        'Database health check failed',
        error instanceof Error ? error.stack : String(error),
      );

      return indicator.down({ message: GENERIC_FAILURE_MESSAGE });
    }
  }
}
