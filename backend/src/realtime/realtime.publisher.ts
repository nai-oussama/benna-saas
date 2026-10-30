import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { waitUntil } from '@vercel/functions';
import { AppConfig } from '../config/configuration';
import { broadcastTopics, TopicKind } from './realtime-topics';

interface Broadcast {
  kind: TopicKind;
  id: string;
  event: string;
}

/**
 * Sends live-update signals over Supabase Realtime.
 *
 * Replaces the Socket.IO gateway: the API runs as a serverless function
 * and can't hold sockets open, so Supabase holds them and the API only
 * publishes, through Realtime's stateless broadcast endpoint.
 *
 * Who may listen is decided when a topic is handed out (see
 * RealtimeController and realtime-topics.ts), not here. What is sent is
 * deliberately only `{ id }`: every client already treats an event as
 * "re-fetch over REST", so nothing here needs to carry order contents.
 *
 * Fire-and-forget, as the gateway's emits were: a lost signal costs a
 * board one refresh cycle, and must never fail the write that caused it.
 * `waitUntil` keeps the function alive until the send finishes on Vercel
 * and is a no-op anywhere else.
 */
@Injectable()
export class RealtimePublisher {
  private readonly logger = new Logger(RealtimePublisher.name);
  private readonly endpoint: string;
  private readonly serviceRoleKey: string;
  private readonly channelSecret: string;

  constructor(configService: ConfigService<AppConfig, true>) {
    const supabase = configService.get('supabase', { infer: true });
    this.endpoint = `${supabase.url}/realtime/v1/api/broadcast`;
    this.serviceRoleKey = supabase.serviceRoleKey;
    this.channelSecret = configService.get('realtime.channelSecret', {
      infer: true,
    });
  }

  emitOrderCreated(order: { id: string; restaurantId: string }): void {
    this.publish([
      { kind: 'kitchen', id: order.restaurantId, event: 'order:created' },
    ]);
  }

  emitOrderUpdated(order: { id: string; restaurantId: string }): void {
    this.publish([
      { kind: 'kitchen', id: order.restaurantId, event: 'order:updated' },
      { kind: 'order', id: order.id, event: 'order:updated' },
    ]);
  }

  // Staff only: nobody is watching a call that doesn't exist yet, so
  // there's no customer channel to reach on creation.
  emitServerCallCreated(call: { id: string; restaurantId: string }): void {
    this.publish([
      { kind: 'kitchen', id: call.restaurantId, event: 'serverCall:created' },
    ]);
  }

  // Both audiences: the floor, so a claimed call drops off every other
  // server's board, and the table, so the diner learns someone is coming.
  emitServerCallUpdated(call: { id: string; restaurantId: string }): void {
    this.publish([
      { kind: 'kitchen', id: call.restaurantId, event: 'serverCall:updated' },
      { kind: 'serverCall', id: call.id, event: 'serverCall:updated' },
    ]);
  }

  private publish(broadcasts: Broadcast[]): void {
    const now = Date.now();
    const messages = broadcasts.flatMap(({ kind, id, event }) =>
      broadcastTopics(this.channelSecret, kind, id, now).map((topic) => ({
        topic,
        event,
        payload: { id },
        private: false,
      })),
    );

    waitUntil(this.send(messages));
  }

  private async send(messages: object[]): Promise<void> {
    try {
      const response = await fetch(this.endpoint, {
        method: 'POST',
        headers: {
          apikey: this.serviceRoleKey,
          Authorization: `Bearer ${this.serviceRoleKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ messages }),
      });

      if (!response.ok) {
        this.logger.warn(`Realtime broadcast refused: HTTP ${response.status}`);
      }
    } catch (error) {
      this.logger.warn(
        `Realtime broadcast failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
