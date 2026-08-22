import { logSafe } from './log-safe';

describe('logSafe', () => {
  /**
   * A security log is evidence. A value that arrived off the wire can
   * carry a newline, and a newline lets the sender append something that
   * reads as a separate, legitimate entry — a forged "Login succeeded"
   * underneath their own failure.
   */
  it.each([
    ['newline', 'a\nLogin succeeded: user=admin'],
    ['carriage return', 'a\rLogin succeeded'],
    ['tab', 'a\tb'],
    ['null byte', 'a\u0000b'],
    ['delete', 'a\u007fb'],
  ])('flattens a %s so one value stays one line', (_name, value) => {
    const result = logSafe(value);

    // Matching control characters is the entire point here.
    // eslint-disable-next-line no-control-regex
    expect(result).not.toMatch(/[\u0000-\u001f\u007f]/);
    expect(result.split('\n')).toHaveLength(1);
  });

  it('caps an oversized value so one request cannot flood the log', () => {
    const result = logSafe('x'.repeat(5000));

    expect(result.length).toBeLessThan(200);
    expect(result.endsWith('…"')).toBe(true);
  });

  it('leaves an ordinary value readable', () => {
    expect(logSafe('owner@example.test')).toBe('"owner@example.test"');
  });

  it('quotes the value so an empty one is still visible as a field', () => {
    expect(logSafe('')).toBe('""');
  });

  it('reports a non-string without pretending it was one', () => {
    expect(logSafe(undefined)).toBe('<none>');
    expect(logSafe(42)).toBe('<number>');
    expect(logSafe({ email: 'x' })).toBe('<object>');
  });
});
