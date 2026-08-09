import { Controller, Get, VERSION_NEUTRAL } from '@nestjs/common';
import { HealthCheck, HealthCheckService } from '@nestjs/terminus';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from '../common/decorators/public.decorator';
import { PrismaHealthIndicator } from './prisma.health';

/**
 * Exposes GET /health for load balancers, container orchestrators
 * (Docker/Kubernetes liveness & readiness probes), and uptime monitors.
 *
 * Deliberately excluded from the global API prefix in main.ts so
 * infrastructure can hit it at a stable, predictable path regardless of
 * API versioning. That alone isn't enough, though: with a `defaultVersion`
 * configured, every controller without an explicit version still gets
 * one, and prefix-exclusion does NOT strip it back out of the final path
 * — so without `version: VERSION_NEUTRAL` here, this would silently be
 * served at /v1/health instead of /health, breaking the Docker
 * HEALTHCHECK and any infra probe hitting the literal /health path.
 */
@Controller({ path: 'health', version: VERSION_NEUTRAL })
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly prismaHealthIndicator: PrismaHealthIndicator,
  ) {}

  // Infra probes don't carry a staff JWT — must stay reachable without one.
  // Also exempt from rate limiting: orchestrators/uptime monitors poll
  // this frequently by design, well above a normal client's request rate.
  @Public()
  @SkipThrottle()
  @Get()
  @HealthCheck()
  check() {
    return this.health.check([
      () => this.prismaHealthIndicator.isHealthy('database'),
    ]);
  }
}
