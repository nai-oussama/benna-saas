import { AddressInfo } from 'node:net';
import { Server } from 'node:http';
import { INestApplication } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, StaffRole } from '@prisma/client';
import { Socket, io } from 'socket.io-client';
import request from 'supertest';
import { App } from 'supertest/types';
import { CUSTOMER_SESSION_COOKIE_NAME } from '../src/customer-session/customer-session.service';
import { createTestApp } from './utils/test-app';
import {
  TenantFixture,
  seedTenant,
  teardownTenant,
} from './utils/tenant-fixtures';

function cookiePair(response: request.Response, name: string): string {
  const setCookie = (response.headers['set-cookie'] ?? []) as unknown as
    string[] | undefined;
  const header = (setCookie ?? []).find((entry) =>
    entry.startsWith(`${name}=`),
  );

  if (!header) {
    throw new Error(`Expected a Set-Cookie header for "${name}"`);
  }

  return header.split(';')[0];
}

function waitForEvent<T>(
  socket: Socket,
  event: string,
  timeoutMs = 5000,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Timed out waiting for "${event}"`));
    }, timeoutMs);

    socket.once(event, (payload: T) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });
}

/**
 * "Realtime Updates (Scope Clarified)": the Kitchen Dashboard receives
 * new/updated orders for its own restaurant only; a customer's
 * order-status view receives updates for its own order only. This is the
 * one e2e suite that needs the app actually listening on a real TCP
 * port (socket.io-client needs a live server, unlike supertest's
 * in-memory requests) — see createTestApp() + app.listen(0) below.
 *
 * Requires a reachable Postgres with migrations applied.
 */
describe('Realtime (e2e)', () => {
  let app: INestApplication<App>;
  let baseUrl: string;
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
  });
  let tenant: TenantFixture;
  let managerToken: string;
  let menuItemId: string;
  let qrToken: string;
  const sockets: Socket[] = [];

  function connect(extraHeaders?: Record<string, string>): Socket {
    const socket = io(baseUrl, {
      transports: ['websocket'],
      forceNew: true,
      extraHeaders,
    });
    sockets.push(socket);
    return socket;
  }

  beforeAll(async () => {
    app = await createTestApp();
    await app.listen(0);
    const httpServer = app.getHttpServer() as unknown as Server;
    const address = httpServer.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${address.port}`;

    tenant = await seedTenant(prisma, 'RT', StaffRole.MANAGER);

    const loginResponse = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: tenant.user.email, password: tenant.user.password });
    managerToken = (loginResponse.body as { data: { accessToken: string } })
      .data.accessToken;

    const category = await prisma.category.create({
      data: { restaurantId: tenant.restaurant.id, name: 'Mains' },
    });
    const menuItem = await prisma.menuItem.create({
      data: {
        restaurantId: tenant.restaurant.id,
        categoryId: category.id,
        name: 'Soup',
        price: '5.00',
      },
    });
    menuItemId = menuItem.id;

    const table = await prisma.table.findUniqueOrThrow({
      where: { id: tenant.table.id },
    });
    qrToken = table.qrToken;
  });

  afterEach(() => {
    for (const socket of sockets.splice(0)) {
      socket.disconnect();
    }
  });

  afterAll(async () => {
    await teardownTenant(prisma, tenant);
    await prisma.$disconnect();
    await app.close();
  });

  it('delivers order:created to a subscribed kitchen room, and order:updated to both the kitchen and the customer order room', async () => {
    const kitchenSocket = connect();
    await waitForEvent(kitchenSocket, 'connect');
    kitchenSocket.emit('kitchen:subscribe', {
      restaurantId: tenant.restaurant.id,
      token: managerToken,
    });
    await waitForEvent(kitchenSocket, 'kitchen:subscribed');

    const scanResponse = await request(app.getHttpServer()).post(
      `/api/v1/qr/${qrToken}/scan`,
    );
    const sessionCookie = cookiePair(
      scanResponse,
      CUSTOMER_SESSION_COOKIE_NAME,
    );

    await request(app.getHttpServer())
      .post('/api/v1/cart/items')
      .set('Cookie', sessionCookie)
      .send({ menuItemId });

    const orderCreated = waitForEvent<{ id: string; restaurantId: string }>(
      kitchenSocket,
      'order:created',
    );
    const placeResponse = await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Cookie', sessionCookie);
    expect(placeResponse.status).toBe(201);
    const orderId = (placeResponse.body as { data: { id: string } }).data.id;

    const createdEvent = await orderCreated;
    expect(createdEvent.id).toBe(orderId);
    expect(createdEvent.restaurantId).toBe(tenant.restaurant.id);

    const customerSocket = connect({ Cookie: sessionCookie });
    await waitForEvent(customerSocket, 'connect');
    customerSocket.emit('order:subscribe', { orderId });
    await waitForEvent(customerSocket, 'order:subscribed');

    const kitchenUpdated = waitForEvent<{ status: string }>(
      kitchenSocket,
      'order:updated',
    );
    const customerUpdated = waitForEvent<{ status: string }>(
      customerSocket,
      'order:updated',
    );

    const statusResponse = await request(app.getHttpServer())
      .patch(
        `/api/v1/restaurants/${tenant.restaurant.id}/orders/${orderId}/status`,
      )
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ status: 'ACCEPTED' });
    expect(statusResponse.status).toBe(200);

    const [kitchenEvent, customerEvent] = await Promise.all([
      kitchenUpdated,
      customerUpdated,
    ]);
    expect(kitchenEvent.status).toBe('ACCEPTED');
    expect(customerEvent.status).toBe('ACCEPTED');
  }, 20000);

  it('rejects kitchen:subscribe with a valid token for a different restaurant', async () => {
    const socket = connect();
    await waitForEvent(socket, 'connect');

    const errorEvent = waitForEvent<{ message: string }>(socket, 'error');
    socket.emit('kitchen:subscribe', {
      restaurantId: 'not-this-restaurant',
      token: managerToken,
    });

    const error = await errorEvent;
    expect(typeof error.message).toBe('string');
  });

  it('rejects order:subscribe with no session cookie', async () => {
    const socket = connect();
    await waitForEvent(socket, 'connect');

    const errorEvent = waitForEvent<{ message: string }>(socket, 'error');
    socket.emit('order:subscribe', { orderId: 'does-not-matter' });

    const error = await errorEvent;
    expect(typeof error.message).toBe('string');
  });
});
