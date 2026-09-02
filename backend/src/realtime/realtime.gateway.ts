import {
  ConnectedSocket,
  MessageBody,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { parse as parseCookie } from 'cookie';
import { Server, Socket } from 'socket.io';
import { isIssuedBeforeCutoff } from '../auth/session-cutoff';
import type { VerifiedStaffToken } from '../auth/supabase/staff-token-verifier.service';
import { StaffTokenVerifier } from '../auth/supabase/staff-token-verifier.service';
import { parseCorsOrigin } from '../config/configuration';
import { CustomerSessionService } from '../customer-session/customer-session.service';
import { PrismaService } from '../database';

interface KitchenSubscribeBody {
  restaurantId: string;
  token: string;
}

interface OrderSubscribeBody {
  orderId: string;
}

interface ServerCallSubscribeBody {
  callId: string;
}

/**
 * The per-restaurant staff room. Named for the Kitchen Dashboard that
 * first needed it, but it is the staff broadcast channel generally — the
 * Service board (server role) joins the same room with the same staff
 * JWT, since both want every order and table-call event for their
 * restaurant and neither should see another tenant's.
 */
export function kitchenRoom(restaurantId: string): string {
  return `kitchen:${restaurantId}`;
}

export function orderRoom(orderId: string): string {
  return `order:${orderId}`;
}

export function serverCallRoom(callId: string): string {
  return `serverCall:${callId}`;
}

/**
 * "Realtime Updates (Scope Clarified)": the Kitchen Dashboard subscribes
 * to a room scoped to its restaurantId; the customer order-status view
 * subscribes to a room scoped to its own orderId. Manager Dashboard
 * (Phase 4) is polling-only — no socket work for it.
 *
 * CORS is pinned to the same origins the HTTP API accepts, rather than
 * reflecting whatever connects. Authorization still happens per
 * subscribe-event — a staff JWT in the message body, or the customer
 * session cookie — because one gateway serves two actor types and the
 * handshake doesn't say which is connecting. But "the real check is
 * elsewhere" is not a reason to hand out credentialed handshakes.
 *
 * `origin: true` reflects the caller's own origin, which combined with
 * `credentials: true` lets any page on the internet open an
 * authenticated socket carrying the visitor's `customer_session` cookie
 * — and in production that cookie is deliberately `SameSite=None`, so
 * the browser attaches it. Guessing an order UUID is what stood between
 * that and reading a stranger's order feed, which is a secret doing a
 * boundary's job. The origin list is the boundary, and the API already
 * maintains one.
 *
 * Read from process.env rather than ConfigService for the same reason as
 * UploadsController's multer limits: decorator options are evaluated at
 * class-definition time, before any DI container exists. The parsing is
 * shared with configuration.ts so the two cannot disagree about what
 * CORS_ORIGIN means.
 */
@WebSocketGateway({
  cors: {
    origin: parseCorsOrigin(process.env.CORS_ORIGIN ?? 'http://localhost:3001'),
    credentials: true,
  },
})
export class RealtimeGateway {
  @WebSocketServer()
  server: Server;

  constructor(
    private readonly staffTokens: StaffTokenVerifier,
    private readonly customerSession: CustomerSessionService,
    private readonly prisma: PrismaService,
  ) {}

  @SubscribeMessage('kitchen:subscribe')
  async handleKitchenSubscribe(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: KitchenSubscribeBody,
  ): Promise<void> {
    let claims: VerifiedStaffToken;

    try {
      // The same verifier the REST path uses, so a Supabase token and an
      // impersonation token are both accepted here exactly as they are
      // there — and neither can be accepted here after being rejected
      // there. Previously this was an inline `jwt.verify` with its own
      // copy of the secret and the algorithm, which is precisely the
      // arrangement that lets two code paths quietly disagree.
      claims = await this.staffTokens.verify(body.token);
    } catch {
      client.emit('error', { message: 'Invalid or expired staff token' });
      return;
    }

    // A signature and an expiry are not enough, for exactly the reason
    // JwtStrategy.validate re-reads the user on every REST request: a
    // staff account can be deleted, moved to another restaurant, or have
    // its password reset long before the 12-hour token it was issued
    // expires. Without this, the socket was the one door those actions
    // didn't close — a dismissed employee, or an attacker whose stolen
    // password had just been changed out from under them, kept a live
    // feed of every order and table call in the restaurant until the
    // token aged out on its own.
    //
    // The room is joined once and then streams indefinitely, so this is
    // the only moment there is to ask.
    if (!(await this.isLiveStaffSession(claims, body.restaurantId))) {
      client.emit('error', { message: 'Invalid or expired staff token' });
      return;
    }

    void client.join(kitchenRoom(body.restaurantId));
    client.emit('kitchen:subscribed', { restaurantId: body.restaurantId });
  }

  /**
   * Whether the account behind a structurally valid staff token is still
   * entitled to this restaurant's feed — the WebSocket counterpart of
   * JwtStrategy.validate, sharing its password-change rule rather than
   * restating it so the two cannot drift apart.
   *
   * `restaurantId` is re-read from the row instead of trusted from the
   * payload: the claim records where the user was when the token was
   * signed, not where they are now.
   */
  private async isLiveStaffSession(
    claims: VerifiedStaffToken,
    restaurantId: string,
  ): Promise<boolean> {
    const user = await this.prisma.user.findUnique({
      where: { id: claims.sub },
      select: {
        restaurantId: true,
        passwordChangedAt: true,
        sessionsRevokedAt: true,
      },
    });

    // The restaurant is compared against the *row*, never a claim.
    // Supabase tokens carry no restaurantId at all now, which removes
    // the question of whether to trust one: a staff member moved
    // between restaurants loses this feed on their next subscribe.
    //
    // Same non-disclosure principle as REST tenant-scoping — a token for
    // the wrong restaurant is refused identically to an invalid one.
    if (!user || user.restaurantId !== restaurantId) {
      return false;
    }

    // Both cutoffs, for the same reason the REST path checks both: a
    // session the user has signed out of must not keep streaming live
    // orders over a socket it opened beforehand.
    return (
      !isIssuedBeforeCutoff(claims.issuedAtSeconds, user.passwordChangedAt) &&
      !isIssuedBeforeCutoff(claims.issuedAtSeconds, user.sessionsRevokedAt)
    );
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

  /**
   * The customer counterpart to the staff Service board: lets the diner
   * who pressed "call the server" see the moment somebody picks it up,
   * instead of staring at a button that did nothing visible.
   *
   * Authorized exactly like order:subscribe — the session cookie must own
   * the call — so one table can't watch another's.
   */
  @SubscribeMessage('serverCall:subscribe')
  async handleServerCallSubscribe(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: ServerCallSubscribeBody,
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

    const call = await this.prisma.serverCall.findFirst({
      where: { id: body.callId, customerSessionId: session.sessionId },
      select: { id: true },
    });

    if (!call) {
      client.emit('error', { message: 'Server call not found' });
      return;
    }

    void client.join(serverCallRoom(body.callId));
    client.emit('serverCall:subscribed', { callId: body.callId });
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

  // Staff only: nobody is watching a call that doesn't exist yet, so
  // there's no customer room to reach on creation.
  emitServerCallCreated(call: { id: string; restaurantId: string }): void {
    this.server
      .to(kitchenRoom(call.restaurantId))
      .emit('serverCall:created', call);
  }

  // Both audiences: the floor, so a claimed call drops off every other
  // server's board, and the table, so the diner learns someone is coming.
  emitServerCallUpdated(call: { id: string; restaurantId: string }): void {
    this.server
      .to(kitchenRoom(call.restaurantId))
      .emit('serverCall:updated', call);
    this.server.to(serverCallRoom(call.id)).emit('serverCall:updated', call);
  }
}
