import { ConfigService } from '@nestjs/config';
import {
  ConnectedSocket,
  MessageBody,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { parse as parseCookie } from 'cookie';
import * as jwt from 'jsonwebtoken';
import { Server, Socket } from 'socket.io';
import { JwtPayload } from '../auth/strategies/jwt.strategy';
import { AppConfig } from '../config/configuration';
import { CustomerSessionService } from '../customer-session/customer-session.service';
import { PrismaService } from '../database';

interface KitchenSubscribeBody {
  restaurantId: string;
  token: string;
}

interface OrderSubscribeBody {
  orderId: string;
}

export function kitchenRoom(restaurantId: string): string {
  return `kitchen:${restaurantId}`;
}

export function orderRoom(orderId: string): string {
  return `order:${orderId}`;
}

/**
 * "Realtime Updates (Scope Clarified)": the Kitchen Dashboard subscribes
 * to a room scoped to its restaurantId; the customer order-status view
 * subscribes to a room scoped to its own orderId. Manager Dashboard
 * (Phase 4) is polling-only — no socket work for it.
 *
 * `cors: { origin: true }` reflects whatever origin connects rather than
 * checking it against CORS_ORIGIN — real authorization here happens per
 * subscribe-event (staff JWT / customer session cookie verified below),
 * not at the transport/CORS layer, so a permissive handshake is fine.
 * Auth happens per-event rather than at connection time because a single
 * gateway serves two different actor types (staff vs. customers) and
 * Socket.IO's handshake doesn't tell us up front which is connecting.
 */
@WebSocketGateway({ cors: { origin: true, credentials: true } })
export class RealtimeGateway {
  @WebSocketServer()
  server: Server;

  private readonly jwtSecret: string;

  constructor(
    configService: ConfigService<AppConfig, true>,
    private readonly customerSession: CustomerSessionService,
    private readonly prisma: PrismaService,
  ) {
    this.jwtSecret = configService.get('jwt.secret', { infer: true });
  }

  @SubscribeMessage('kitchen:subscribe')
  handleKitchenSubscribe(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: KitchenSubscribeBody,
  ): void {
    let payload: JwtPayload;

    try {
      payload = jwt.verify(body.token, this.jwtSecret) as JwtPayload;
    } catch {
      client.emit('error', { message: 'Invalid or expired staff token' });
      return;
    }

    // Same non-disclosure principle as REST tenant-scoping: a token for
    // the wrong restaurant is rejected identically to an invalid one.
    if (payload.restaurantId !== body.restaurantId) {
      client.emit('error', { message: 'Invalid or expired staff token' });
      return;
    }

    void client.join(kitchenRoom(body.restaurantId));
    client.emit('kitchen:subscribed', { restaurantId: body.restaurantId });
  }

  @SubscribeMessage('order:subscribe')
  async handleOrderSubscribe(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: OrderSubscribeBody,
  ): Promise<void> {
    const cookieHeader = client.handshake.headers.cookie;
    const token = cookieHeader
      ? parseCookie(cookieHeader)[this.customerSession.cookieName]
      : undefined;

    if (!token) {
      client.emit('error', { message: 'No active session' });
      return;
    }

    let session: ReturnType<CustomerSessionService['verify']>;
    try {
      session = this.customerSession.verify(token);
    } catch {
      client.emit('error', { message: 'No active session' });
      return;
    }

    // A session may only subscribe to an order it created — mirrors the
    // REST-level scoping in OrdersService.findOneForSession.
    const order = await this.prisma.order.findFirst({
      where: { id: body.orderId, customerSessionId: session.sessionId },
      select: { id: true },
    });

    if (!order) {
      client.emit('error', { message: 'Order not found' });
      return;
    }

    void client.join(orderRoom(body.orderId));
    client.emit('order:subscribed', { orderId: body.orderId });
  }

  emitOrderCreated(order: { id: string; restaurantId: string }): void {
    this.server
      .to(kitchenRoom(order.restaurantId))
      .emit('order:created', order);
  }

  emitOrderUpdated(order: { id: string; restaurantId: string }): void {
    this.server
      .to(kitchenRoom(order.restaurantId))
      .emit('order:updated', order);
    this.server.to(orderRoom(order.id)).emit('order:updated', order);
  }
}
