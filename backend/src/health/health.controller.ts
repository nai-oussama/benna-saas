import { Controller, Get } from '@nestjs/common';
import { HealthCheck, HealthCheckService } from '@nestjs/terminus';
import { PrismaHealthIndicator } from './prisma.health';

/**
 * Exposes GET /health for load balancers, container orchestrators
 * (Docker/Kubernetes liveness & readiness probes), and uptime monitors.
 *
 * Deliberately excluded from the global API prefix in main.ts so
 * infrastructure can hit it at a stable, predictable path regardless of
 * API versioning.
 */
@Controller('health')
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly prismaHealthIndicator: PrismaHealthIndicator,
  ) {}

  @Get()
  @HealthCheck()
  check() {
    return this.health.check([
      () => this.prismaHealthIndicator.isHealthy('database'),
    ]);
  }
}
