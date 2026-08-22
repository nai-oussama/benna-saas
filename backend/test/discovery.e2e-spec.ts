import { INestApplication } from '@nestjs/common';
import { OrderStatus, StaffRole } from '@prisma/client';
import request from 'supertest';
import { App } from 'supertest/types';
import { createTestPrismaClient } from './utils/prisma-client';
import { createTestApp } from './utils/test-app';
import {
  TenantFixture,
  seedTenant,
  teardownTenant,
} from './utils/tenant-fixtures';

interface DiscoverySummary {
  id: string;
  name: string;
  cuisine: string | null;
  deliveryEnabled: boolean;
  rating: number | null;
  reviewCount: number;
  distanceKm: number | null;
}

interface DiscoveryProfile extends DiscoverySummary {
  phone: string | null;
  menu: { id: string; name: string; items: { id: string; name: string }[] }[];
  reviews: { id: string; rating: number; comment: string | null }[];
}

// Algiers city centre — the "customer position" every distance assertion
// below is relative to.
const CUSTOMER_LAT = 36.7538;
const CUSTOMER_LNG = 3.0588;

/**
 * The public, no-sign-in discovery surface: browsing restaurants, sorting
 * by nearest/best, and opening one restaurant's public profile. Requires a
 * reachable Postgres with migrations applied.
 *
 * The listing is platform-wide by design (that's what discovery means), so
 * every assertion here filters down to this suite's own fixtures rather
 * than asserting on the full list — other suites' restaurants may be
 * present in the same database.
 */
describe('Discovery (e2e)', () => {
  let app: INestApplication<App>;
  const prisma = createTestPrismaClient();
  let nearTenant: TenantFixture;
  let farTenant: TenantFixture;

  beforeAll(async () => {
    app = await createTestApp();
    nearTenant = await seedTenant(prisma, 'DiscoveryNear', StaffRole.MANAGER);
    farTenant = await seedTenant(prisma, 'DiscoveryFar', StaffRole.MANAGER);

    // ~1 km east of the customer.
    await prisma.restaurant.update({
      where: { id: nearTenant.restaurant.id },
      data: {
        cuisine: 'Neapolitan Pizza',
        description: 'Wood-fired pizza a block from the water.',
        latitude: CUSTOMER_LAT,
        longitude: CUSTOMER_LNG + 0.011,
        deliveryEnabled: true,
      },
    });

    // ~11 km east of the customer.
    await prisma.restaurant.update({
      where: { id: farTenant.restaurant.id },
      data: {
        cuisine: 'Seafood',
        latitude: CUSTOMER_LAT,
        longitude: CUSTOMER_LNG + 0.12,
      },
    });
  });

  afterAll(async () => {
    await teardownTenant(prisma, nearTenant);
    await teardownTenant(prisma, farTenant);
    await prisma.$disconnect();
    await app.close();
  });

  function findOwn(body: unknown, id: string): DiscoverySummary | undefined {
    return (body as { data: DiscoverySummary[] }).data.find((r) => r.id === id);
  }

  it('lists restaurants with no staff token and no customer session', async () => {
    const response = await request(app.getHttpServer()).get(
      '/api/v1/discover/restaurants?limit=50',
    );

    expect(response.status).toBe(200);
    expect(findOwn(response.body, nearTenant.restaurant.id)).toBeDefined();
  });

  it('filters by a search term across name and cuisine', async () => {
    const response = await request(app.getHttpServer()).get(
      '/api/v1/discover/restaurants?search=neapolitan',
    );

    expect(response.status).toBe(200);
    expect(findOwn(response.body, nearTenant.restaurant.id)).toBeDefined();
    expect(findOwn(response.body, farTenant.restaurant.id)).toBeUndefined();
  });

  it('returns a distance and orders the nearer restaurant first', async () => {
    const response = await request(app.getHttpServer()).get(
      `/api/v1/discover/restaurants?sort=nearest&limit=50&lat=${CUSTOMER_LAT}&lng=${CUSTOMER_LNG}`,
    );

    expect(response.status).toBe(200);
    const near = findOwn(response.body, nearTenant.restaurant.id);
    const far = findOwn(response.body, farTenant.restaurant.id);
    expect(near?.distanceKm).toBeCloseTo(1, 0);
    expect(far?.distanceKm).toBeCloseTo(10.7, 0);

    const ids = (response.body as { data: DiscoverySummary[] }).data.map(
      (r) => r.id,
    );
    expect(ids.indexOf(nearTenant.restaurant.id)).toBeLessThan(
      ids.indexOf(farTenant.restaurant.id),
    );
  });

  it('filters to restaurants that deliver, and to those that do not', async () => {
    const delivering = await request(app.getHttpServer()).get(
      '/api/v1/discover/restaurants?delivery=true&limit=50',
    );

    expect(delivering.status).toBe(200);
    expect(findOwn(delivering.body, nearTenant.restaurant.id)).toMatchObject({
      deliveryEnabled: true,
    });
    expect(findOwn(delivering.body, farTenant.restaurant.id)).toBeUndefined();

    const showcaseOnly = await request(app.getHttpServer()).get(
      '/api/v1/discover/restaurants?delivery=false&limit=50',
    );

    expect(showcaseOnly.status).toBe(200);
    expect(findOwn(showcaseOnly.body, farTenant.restaurant.id)).toMatchObject({
      deliveryEnabled: false,
    });
    expect(
      findOwn(showcaseOnly.body, nearTenant.restaurant.id),
    ).toBeUndefined();
  });

  it('lists both kinds when no delivery filter is sent', async () => {
    const response = await request(app.getHttpServer()).get(
      '/api/v1/discover/restaurants?limit=50',
    );

    expect(findOwn(response.body, nearTenant.restaurant.id)).toBeDefined();
    expect(findOwn(response.body, farTenant.restaurant.id)).toBeDefined();
  });

  it('rejects a delivery filter that is not a boolean', async () => {
    const response = await request(app.getHttpServer()).get(
      '/api/v1/discover/restaurants?delivery=maybe',
    );

    // Rejected outright rather than quietly read as false, which would
    // hide every delivering restaurant on a typo.
    expect(response.status).toBe(400);
  });

  it('rejects coordinates that are not real lat/lng values', async () => {
    const response = await request(app.getHttpServer()).get(
      '/api/v1/discover/restaurants?lat=99&lng=3.05',
    );

    expect(response.status).toBe(400);
  });

  it('returns a public profile with the menu preview, but only available items', async () => {
    const category = await prisma.category.create({
      data: { restaurantId: nearTenant.restaurant.id, name: 'Pizza' },
    });
    await prisma.menuItem.createMany({
      data: [
        {
          restaurantId: nearTenant.restaurant.id,
          categoryId: category.id,
          name: 'Margherita',
          price: '9.50',
        },
        {
          restaurantId: nearTenant.restaurant.id,
          categoryId: category.id,
          name: 'Sold Out Calzone',
          price: '12.00',
          available: false,
        },
      ],
    });

    const response = await request(app.getHttpServer()).get(
      `/api/v1/discover/restaurants/${nearTenant.restaurant.id}`,
    );

    expect(response.status).toBe(200);
    const profile = (response.body as { data: DiscoveryProfile }).data;
    expect(profile.cuisine).toBe('Neapolitan Pizza');
    expect(profile.menu).toHaveLength(1);
    expect(profile.menu[0].items.map((item) => item.name)).toEqual([
      'Margherita',
    ]);
  });

  it('exposes review ratings without the session or order behind them', async () => {
    const order = await prisma.order.create({
      data: {
        restaurantId: farTenant.restaurant.id,
        tableId: farTenant.table.id,
        customerSessionId: 'discovery-e2e-session',
        status: OrderStatus.PAID,
        total: '25.00',
      },
    });
    await prisma.review.create({
      data: {
        restaurantId: farTenant.restaurant.id,
        orderId: order.id,
        customerSessionId: 'discovery-e2e-session',
        rating: 5,
        comment: 'Excellent',
      },
    });

    const response = await request(app.getHttpServer()).get(
      `/api/v1/discover/restaurants/${farTenant.restaurant.id}`,
    );

    expect(response.status).toBe(200);
    const profile = (response.body as { data: DiscoveryProfile }).data;
    expect(profile.rating).toBe(5);
    expect(profile.reviewCount).toBe(1);
    expect(Object.keys(profile.reviews[0]).sort()).toEqual([
      'comment',
      'createdAt',
      'id',
      'rating',
    ]);
  });

  it('404s for a restaurant that does not exist', async () => {
    const response = await request(app.getHttpServer()).get(
      '/api/v1/discover/restaurants/00000000-0000-4000-8000-000000000000',
    );

    expect(response.status).toBe(404);
  });
});
