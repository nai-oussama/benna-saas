import {
  addDays,
  addMonths,
  hasElapsed,
  wholeDaysUntil,
} from './billing-period.util';

describe('addDays', () => {
  it('adds exactly 15 × 24 hours for the trial window', () => {
    const start = new Date('2026-08-17T22:30:00.000Z');

    expect(addDays(start, 15).toISOString()).toBe('2026-09-01T22:30:00.000Z');
  });

  it('is unaffected by the process timezone', () => {
    // The property that makes trial expiry safe: the same instant in,
    // the same instant out, whatever TZ the server happens to run under.
    // Both of these are the same moment, written from two zones.
    const fromAlgiers = new Date('2026-03-28T23:30:00+01:00');
    const fromUtc = new Date('2026-03-28T22:30:00Z');

    expect(addDays(fromAlgiers, 15).getTime()).toBe(
      addDays(fromUtc, 15).getTime(),
    );
  });

  it('does not lose or gain an hour across a DST boundary', () => {
    // 29 March 2026 is the European spring-forward. A calendar-day
    // implementation would return a window 23 hours short of 15 days
    // for a reader in such a zone; this one cannot.
    const before = new Date('2026-03-25T12:00:00.000Z');
    const end = addDays(before, 15);

    expect(end.getTime() - before.getTime()).toBe(15 * 24 * 60 * 60 * 1000);
  });
});

describe('addMonths', () => {
  it('renews on the same day of the following month', () => {
    expect(addMonths(new Date('2026-08-17T10:00:00Z'), 1).toISOString()).toBe(
      '2026-09-17T10:00:00.000Z',
    );
  });

  it('clamps to the last day rather than rolling into the next month', () => {
    // JavaScript's default would give 3 March here, quietly handing over
    // days that weren't bought and moving the renewal date every month.
    expect(addMonths(new Date('2026-01-31T09:00:00Z'), 1).toISOString()).toBe(
      '2026-02-28T09:00:00.000Z',
    );
  });

  it('crosses a year boundary', () => {
    expect(addMonths(new Date('2026-12-15T00:00:00Z'), 1).toISOString()).toBe(
      '2027-01-15T00:00:00.000Z',
    );
  });
});

describe('hasElapsed', () => {
  const deadline = new Date('2026-08-17T12:00:00Z');

  it('is false a millisecond before and true at the instant itself', () => {
    expect(hasElapsed(deadline, new Date('2026-08-17T11:59:59.999Z'))).toBe(
      false,
    );
    // The deadline instant belongs to "elapsed": the period sold has
    // been served in full.
    expect(hasElapsed(deadline, deadline)).toBe(true);
  });

  it('treats a missing deadline as not elapsed', () => {
    // A subscription with no trial and no paid period is decided by its
    // status, not by pretending its deadline passed long ago.
    expect(hasElapsed(null, new Date())).toBe(false);
    expect(hasElapsed(undefined, new Date())).toBe(false);
  });
});

describe('wholeDaysUntil', () => {
  const now = new Date('2026-08-17T12:00:00Z');

  it('rounds a partial day up, so the counter never reads 0 while access still works', () => {
    expect(wholeDaysUntil(new Date('2026-08-17T18:00:00Z'), now)).toBe(1);
    expect(wholeDaysUntil(new Date('2026-08-18T12:00:00Z'), now)).toBe(1);
    expect(wholeDaysUntil(new Date('2026-09-01T12:00:00Z'), now)).toBe(15);
  });

  it('floors at zero once the deadline has passed', () => {
    expect(wholeDaysUntil(new Date('2026-08-16T12:00:00Z'), now)).toBe(0);
    expect(wholeDaysUntil(now, now)).toBe(0);
    expect(wholeDaysUntil(null, now)).toBe(0);
  });
});
