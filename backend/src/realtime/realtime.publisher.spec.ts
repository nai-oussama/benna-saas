import { ConfigService } from '@nestjs/config';
import { AppConfig } from '../config/configuration';
import { broadcastTopics } from './realtime-topics';
import { RealtimePublisher } from './realtime.publisher';

const SECRET = 'a-realtime-channel-secret-of-at-least-32-chars';

interface SentMessage {
  topic: string;
  event: string;
  payload: unknown;
}

describe('RealtimePublisher', () => {
  let fetchMock: jest.SpyInstance;
  let publisher: RealtimePublisher;

  beforeEach(() => {
    fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(new Response(null, { status: 202 }));
    const values: Record<string, unknown> = {
      supabase: {
        url: 'https://ref.supabase.co',
        serviceRoleKey: 'service-key',
      },
      'realtime.channelSecret': SECRET,
    };
    publisher = new RealtimePublisher({
      get: (key: string) => values[key],
    } as unknown as ConfigService<AppConfig, true>);
  });

  afterEach(() => {
    fetchMock.mockRestore();
  });

  async function sent(): Promise<SentMessage[]> {
    // Sends are fire-and-forget; let the microtask that issues them run.
    await new Promise((resolve) => setImmediate(resolve));
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://ref.supabase.co/realtime/v1/api/broadcast');
    expect((init.headers as Record<string, string>).apikey).toBe('service-key');

    return (JSON.parse(init.body as string) as { messages: SentMessage[] })
      .messages;
  }

  it('sends order:created only to the restaurant staff topics', async () => {
    publisher.emitOrderCreated({ id: 'order-1', restaurantId: 'restaurant-1' });

    const messages = await sent();
    expect(messages.map((m) => m.topic)).toEqual(
      broadcastTopics(SECRET, 'kitchen', 'restaurant-1', Date.now()),
    );
    expect(messages.every((m) => m.event === 'order:created')).toBe(true);
  });

  it('sends order:updated to the staff and to that order', async () => {
    publisher.emitOrderUpdated({ id: 'order-1', restaurantId: 'restaurant-1' });

    const topics = (await sent()).map((m) => m.topic);
    expect(topics).toEqual(
      expect.arrayContaining([
        ...broadcastTopics(SECRET, 'kitchen', 'restaurant-1', Date.now()),
        ...broadcastTopics(SECRET, 'order', 'order-1', Date.now()),
      ]),
    );
  });

  it('sends only an id, never the record itself', async () => {
    publisher.emitServerCallUpdated({
      id: 'call-1',
      restaurantId: 'restaurant-1',
      tableNumber: '6',
    } as { id: string; restaurantId: string });

    for (const message of await sent()) {
      expect(message.payload).toEqual({
        id: message.topic.startsWith('kitchen:') ? 'restaurant-1' : 'call-1',
      });
    }
  });

  it('never throws into the write that triggered it', async () => {
    fetchMock.mockRejectedValue(new Error('network down'));

    expect(() =>
      publisher.emitServerCallCreated({ id: 'c', restaurantId: 'r' }),
    ).not.toThrow();
    await new Promise((resolve) => setImmediate(resolve));
  });
});
