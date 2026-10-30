import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, ServerCallStatus } from '@prisma/client';
import { PrismaService } from '../database';
import type { CustomerSessionPayload } from '../customer-session/customer-session.service';
import { RealtimePublisher } from '../realtime/realtime.publisher';
import { SafeUser } from '../users/safe-user';

// Prisma's "unique constraint failed" — here it can only be the
// server_calls_openTableId_key index, i.e. this table already has an open
// call. See raise() for why that's a success, not an error.
const UNIQUE_VIOLATION = 'P2002';

/**
 * What a table call looks like on the wire, to staff and customer alike.
 *
 * Flattened rather than returning the raw row with nested relations: the
 * Service board needs the table *number* (the row only has a uuid) and
 * the name of whoever took the call, and the customer's "someone's on the
 * way" banner needs nothing else either. `customerSessionId` is
 * deliberately absent — it's a session secret, not display data.
 */
export interface ServerCallView {
  id: string;
  restaurantId: string;
  tableId: string;
  tableNumber: string;
  status: ServerCallStatus;
  acknowledgedByName: string | null;
  acknowledgedAt: Date | null;
  createdAt: Date;
}

const CALL_INCLUDE = {
  table: { select: { tableNumber: true } },
  acknowledgedBy: { select: { name: true } },
} satisfies Prisma.ServerCallInclude;

type ServerCallRow = Prisma.ServerCallGetPayload<{
  include: typeof CALL_INCLUDE;
}>;

function toView(call: ServerCallRow): ServerCallView {
  return {
    id: call.id,
    restaurantId: call.restaurantId,
    tableId: call.tableId,
    tableNumber: call.table.tableNumber,
    status: call.status,
    acknowledgedByName: call.acknowledgedBy?.name ?? null,
    acknowledgedAt: call.acknowledgedAt,
    createdAt: call.createdAt,
  };
}

/**
 * "Call the server" — the escape hatch for everything the app can't do
 * for a diner: nothing on the menu appeals, the food came out wrong, they
 * want to ask about an allergy, they want to pay in cash.
 *
 * Deliberately a buzzer and not a messaging feature. The customer side
 * has exactly one button and the staff side exactly one, because the only
 * useful outcome is a person walking to the table.
 */
@Injectable()
export class ServerCallsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtimePublisher: RealtimePublisher,
  ) {}

  /**
   * Customer side: press the button.
   *
   * Idempotent per table, and idempotent at the database rather than by
   * checking first. A diner who gets no immediate response presses again;
   * two phones at one table press at once; the page gets refreshed
   * mid-request. A read-then-insert would let every one of those through
   * as a separate row and bury the floor staff in duplicates of the same
   * table. Instead the insert races the unique index on openTableId, and
   * losing that race means the call the customer wanted already exists —
   * so we hand it back as if they'd created it.
   *
   * Table and restaurant come from the signed QR-scan cookie, never from
   * the request body, so a customer cannot buzz a table they aren't at.
   */
  async raise(session: CustomerSessionPayload): Promise<ServerCallView> {
    // Read-through to fail cleanly if the table was deleted since the QR
    // code was scanned — otherwise the insert below would surface as a
    // raw foreign-key error.
    // `qrToken` is in the WHERE alongside the ids: the same rotation that
    // ends a session's right to order also ends its right to buzz the
    // floor, or regenerating a leaked code would still leave whoever
    // holds it able to summon staff to that table. Rotated, deleted and
    // wrong-tenant all answer identically — scan again.
    const table = await this.prisma.table.findFirst({
      where: {
        id: session.tableId,
        restaurantId: session.restaurantId,
        qrToken: session.qrToken,
      },
      select: { id: true },
    });

    if (!table) {
      throw new NotFoundException(
        'This table is no longer available — please scan the QR code again.',
      );
    }

    // Two attempts, not a loop: the second is only for the narrow case
    // where the call that beat us was acknowledged in the gap between our
    // failed insert and our read, freeing the table again. If the retry
    // also collides, some other press won and that call is the one the
    // customer wanted anyway.
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const created = await this.prisma.serverCall.create({
          data: {
            restaurantId: session.restaurantId,
            tableId: session.tableId,
            customerSessionId: session.sessionId,
            // Mirrors tableId only while OPEN; the unique index on it is
            // what makes "one open call per table" a hard guarantee.
            openTableId: session.tableId,
          },
          include: CALL_INCLUDE,
        });

        const view = toView(created);
        this.realtimePublisher.emitServerCallCreated(view);

        return view;
      } catch (error) {
        if (
          !(error instanceof Prisma.PrismaClientKnownRequestError) ||
          error.code !== UNIQUE_VIOLATION
        ) {
          throw error;
        }

        const existing = await this.findOpenForTable(session.tableId);
        if (existing) {
          return existing;
        }
      }
    }

    // Both inserts collided and both reads came up empty — the table is
    // being buzzed and answered faster than this request can observe,
    // which means a server is already on their way regardless.
    const latest = await this.findLatestForSession(session.sessionId);
    if (latest) {
      return latest;
    }

    throw new ConflictException(
      'Someone at this table just called a server — one is already on the way.',
    );
  }

  /**
   * Customer side: "has anyone picked this up yet?" — scoped to the
   * session that raised it, the same discipline as order status lookups.
   * Returns the session's own most recent call, open or just answered, so
   * the banner can say "a server is on the way" and then who came.
   */
  async findLatestForSession(
    customerSessionId: string,
  ): Promise<ServerCallView | null> {
    const call = await this.prisma.serverCall.findFirst({
      where: { customerSessionId },
      include: CALL_INCLUDE,
      orderBy: { createdAt: 'desc' },
    });

    return call ? toView(call) : null;
  }

  /** Staff side: the Service board. Longest wait first. */
  async findOpen(restaurantId: string): Promise<ServerCallView[]> {
    const calls = await this.prisma.serverCall.findMany({
      where: { restaurantId, status: ServerCallStatus.OPEN },
      include: CALL_INCLUDE,
      orderBy: { createdAt: 'asc' },
    });

    return calls.map(toView);
  }

  /**
   * Staff side: "I've got this one."
   *
   * The same compare-and-set as marking an order served, for the same
   * reason: on a busy floor two servers see the buzzer light up together,
   * and both walking to table 6 is exactly the waste this feature exists
   * to prevent. Putting `status: OPEN` in the WHERE means the update
   * decides the winner — the loser is told who took it and goes back to
   * their own section.
   */
  async acknowledge(
    restaurantId: string,
    id: string,
    actor: SafeUser,
  ): Promise<ServerCallView> {
    const claimed = await this.prisma.serverCall.updateMany({
      where: { id, restaurantId, status: ServerCallStatus.OPEN },
      data: {
        status: ServerCallStatus.ACKNOWLEDGED,
        // Released in the same statement, so the table is free to raise a
        // fresh call the moment this one is answered.
        openTableId: null,
        acknowledgedById: actor.id,
        acknowledgedAt: new Date(),
      },
    });

    // Read after the write either way: on success it's the committed row
    // to broadcast, on failure it names whoever won.
    const call = await this.prisma.serverCall.findFirst({
      where: { id, restaurantId },
      include: CALL_INCLUDE,
    });

    if (!call) {
      throw new NotFoundException(`Server call ${id} not found`);
    }

    const view = toView(call);

    if (claimed.count === 0) {
      throw new ConflictException(
        view.acknowledgedByName
          ? `${view.acknowledgedByName} is already taking care of table ${view.tableNumber}.`
          : `Table ${view.tableNumber}'s call has already been answered.`,
      );
    }

    this.realtimePublisher.emitServerCallUpdated(view);

    return view;
  }

  private async findOpenForTable(
    tableId: string,
  ): Promise<ServerCallView | null> {
    // Queried by openTableId rather than (tableId, status) so it reads
    // the exact row the unique index just rejected us for.
    const call = await this.prisma.serverCall.findUnique({
      where: { openTableId: tableId },
      include: CALL_INCLUDE,
    });

    return call ? toView(call) : null;
  }
}
