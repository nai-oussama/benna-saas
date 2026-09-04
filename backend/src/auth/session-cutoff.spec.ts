import { isIssuedBeforeCutoff } from './session-cutoff';

/** `iat` is in whole seconds; the cutoffs are millisecond-precise Dates. */
function secondsOf(date: Date): number {
  return Math.floor(date.getTime() / 1000);
}

describe('isIssuedBeforeCutoff', () => {
  const cutoff = new Date('2026-03-01T12:00:00.000Z');
  const cutoffSeconds = secondsOf(cutoff);

  /**
   * An account that has never reset a password or signed out has no
   * cutoff at all, and every token it holds stands on its own signature
   * and expiry — which is the ordinary case for almost every request.
   */
  it('accepts anything when no cutoff has ever been set', () => {
    expect(isIssuedBeforeCutoff(cutoffSeconds - 10_000, null)).toBe(false);
    expect(isIssuedBeforeCutoff(undefined, null)).toBe(false);
  });

  it('rejects a token minted before the cutoff', () => {
    expect(isIssuedBeforeCutoff(cutoffSeconds - 1, cutoff)).toBe(true);
  });

  it('accepts a token minted after it', () => {
    expect(isIssuedBeforeCutoff(cutoffSeconds + 1, cutoff)).toBe(false);
  });

  /**
   * The boundary is the whole point of the rounding, not an accident of
   * it. `setPassword` stamps a millisecond-precise timestamp and then
   * immediately mints a replacement session; that token's `iat`
   * truncates to the second *below* the stamp, so a strict comparison
   * would reject the very session the reset just issued.
   */
  it('survives a token issued in the same second as the cutoff', () => {
    const midSecondCutoff = new Date('2026-03-01T12:00:00.750Z');

    expect(
      isIssuedBeforeCutoff(secondsOf(midSecondCutoff), midSecondCutoff),
    ).toBe(false);
  });

  /**
   * A token that cannot be dated cannot be shown to postdate the cutoff
   * either — and an account carrying a cutoff at all is exactly the one
   * where guessing wrong is expensive, so the undatable token loses.
   */
  it('refuses a token with no iat once a cutoff exists', () => {
    expect(isIssuedBeforeCutoff(undefined, cutoff)).toBe(true);
  });

  /**
   * The cutoff only ever looks backwards. A future-dated stamp (clock
   * skew between the API and Postgres, say) invalidates current tokens
   * rather than being ignored — failing closed on the side that ends
   * sessions early rather than extending revoked ones.
   */
  it('invalidates present-day tokens against a future cutoff', () => {
    const future = new Date(Date.now() + 3_600_000);

    expect(isIssuedBeforeCutoff(Math.floor(Date.now() / 1000), future)).toBe(
      true,
    );
  });
});
