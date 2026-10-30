import {
  broadcastTopics,
  epochAt,
  ticketFor,
  topicFor,
  TOPIC_EPOCH_MS,
} from './realtime-topics';

const SECRET = 'a-realtime-channel-secret-of-at-least-32-chars';
const NOW = 1_800_000_000_000;

describe('realtime topics', () => {
  it('cannot be derived from the id alone', () => {
    const topic = topicFor(SECRET, 'kitchen', 'restaurant-1', epochAt(NOW));

    expect(topic.startsWith('kitchen:restaurant-1:')).toBe(true);
    expect(topic).not.toBe(
      topicFor(
        'some-other-secret-of-at-least-32-chars!!',
        'kitchen',
        'restaurant-1',
        epochAt(NOW),
      ),
    );
  });

  it('differs per kind, per id and per epoch', () => {
    const epoch = epochAt(NOW);
    const base = topicFor(SECRET, 'order', 'x', epoch);

    expect(topicFor(SECRET, 'serverCall', 'x', epoch)).not.toBe(base);
    expect(topicFor(SECRET, 'order', 'y', epoch)).not.toBe(base);
    expect(topicFor(SECRET, 'order', 'x', epoch + 1)).not.toBe(base);
  });

  it('issues a ticket that expires at the end of the current epoch', () => {
    const ticket = ticketFor(SECRET, 'kitchen', 'restaurant-1', NOW);

    expect(ticket.topic).toBe(
      topicFor(SECRET, 'kitchen', 'restaurant-1', epochAt(NOW)),
    );
    expect(new Date(ticket.expiresAt).getTime()).toBe(
      (epochAt(NOW) + 1) * TOPIC_EPOCH_MS,
    );
  });

  it('keeps reaching a ticket holder for one epoch after it expires, and no longer', () => {
    const ticket = ticketFor(SECRET, 'order', 'order-1', NOW);
    const nextEpoch = NOW + TOPIC_EPOCH_MS;
    const twoLater = NOW + 2 * TOPIC_EPOCH_MS;

    expect(broadcastTopics(SECRET, 'order', 'order-1', NOW)).toContain(
      ticket.topic,
    );
    expect(broadcastTopics(SECRET, 'order', 'order-1', nextEpoch)).toContain(
      ticket.topic,
    );
    expect(broadcastTopics(SECRET, 'order', 'order-1', twoLater)).not.toContain(
      ticket.topic,
    );
  });
});
