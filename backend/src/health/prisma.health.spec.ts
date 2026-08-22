import { Logger } from '@nestjs/common';
import { HealthIndicatorService } from '@nestjs/terminus';
import { PrismaService } from '../database';
import { PrismaHealthIndicator } from './prisma.health';

/**
 * A stand-in for Terminus's indicator factory that records what the
 * check reported, so these can assert on the payload rather than on
 * Terminus's own response assembly.
 */
function buildIndicatorService(key: string) {
  const down = jest.fn((detail?: Record<string, unknown>) => ({
    [key]: { status: 'down', ...detail },
  }));
  const up = jest.fn(() => ({ [key]: { status: 'up' } }));

  return {
    service: {
      check: () => ({ up, down }),
    } as unknown as HealthIndicatorService,
    up,
    down,
  };
}

function buildPrisma(queryImpl: () => Promise<unknown>): PrismaService {
  return { $queryRaw: queryImpl } as unknown as PrismaService;
}

describe('PrismaHealthIndicator', () => {
  beforeAll(() => {
    jest.spyOn(Logger.prototype, 'error').mockImplementation();
  });

  afterAll(() => {
    jest.restoreAllMocks();
  });

  it('reports up when the database answers', async () => {
    const { service, up } = buildIndicatorService('database');
    const indicator = new PrismaHealthIndicator(
      buildPrisma(() => Promise.resolve([{ 1: 1 }])),
      service,
    );

    await indicator.isHealthy('database');

    expect(up).toHaveBeenCalled();
  });

  /**
   * /health is @Public() and @SkipThrottle(), so whatever this returns is
   * readable by anyone, as often as they like, at exactly the moment the
   * system is least healthy. Driver errors name hosts, ports and roles.
   */
  it('does not leak the driver error to the caller when the database is down', async () => {
    const { service, down } = buildIndicatorService('database');
    const indicator = new PrismaHealthIndicator(
      buildPrisma(() =>
        Promise.reject(
          new Error(
            "Can't reach database server at `db-prod.internal:5432` as user `app_admin`",
          ),
        ),
      ),
      service,
    );

    await indicator.isHealthy('database');

    const [detail] = down.mock.calls[0] as [{ message: string }];
    expect(detail.message).toBe('Database is not reachable');
    expect(detail.message).not.toMatch(/db-prod\.internal|5432|app_admin/);
  });

  it('still records the full failure in the server log', async () => {
    const error = jest.spyOn(Logger.prototype, 'error').mockImplementation();
    const { service } = buildIndicatorService('database');
    const indicator = new PrismaHealthIndicator(
      buildPrisma(() => Promise.reject(new Error('connection refused'))),
      service,
    );

    await indicator.isHealthy('database');

    expect(error).toHaveBeenCalled();
    expect(error.mock.calls.flat().join(' ')).toMatch(/connection refused/);
  });
});
