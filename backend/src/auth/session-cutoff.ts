/**
 * Whether a token predates a moment that invalidated it.
 *
 * Two things set such a moment, and both work the same way: replacing a
 * password (`User.passwordChangedAt`, see UsersService.setPassword) and
 * signing out (`User.sessionsRevokedAt`, see UsersService.revokeSessions).
 * Either way a token minted before it is refused even though its
 * signature and expiry are both perfectly good — which is what makes
 * "reset the password" and "log out" mean anything against a stateless
 * JWT.
 *
 * Compared at whole-second resolution because that is all `iat` carries.
 * The rounding is deliberately generous — a token issued in the same
 * second as the cutoff survives — since the alternative would reject the
 * fresh token handed back by the reset itself, whose `iat` truncates to
 * just before the millisecond-precise timestamp that triggered it.
 *
 * KNOWN ISSUE (2026-09-04): that grace window is wider than it looks.
 * A sign-out and a token issued in the same second leave the token
 * valid until its own `exp` — the exact window this is meant to close.
 * It needs a race to hit, but test/logout-revocation.e2e-spec.ts hits it
 * often enough to fail intermittently in both directions; see the note
 * at the top of that file for the investigation and a suggested fix
 * (sub-second cutoffs compared with an explicit tolerance, rather than a
 * grace window that is really a rounding artifact). Confirmed unrelated
 * to the Supabase Auth migration.
 *
 * ---
 *
 * **This is necessary but no longer sufficient, and the difference
 * matters.** Under the old self-issued tokens, `iat` was stamped once at
 * login and never moved, so this check alone fully revoked a session.
 * A Supabase access token is short-lived and re-minted by the refresh
 * token, and *each refresh carries a new, later `iat`* — so a session
 * that refreshes after the cutoff produces a token this function will
 * happily accept.
 *
 * The cutoff therefore has to be paired with revoking the refresh token
 * on the Supabase side (`auth.admin.signOut(jwt, 'global')`). The two
 * halves do different jobs and neither is redundant:
 *
 *   - the stamp closes the window *now*, for the access token already
 *     in the caller's hands, which Supabase cannot revoke and which
 *     stays valid until its own `exp`;
 *   - the global sign-out stops that session ever being renewed past
 *     the cutoff.
 *
 * Lose the first and a signed-out user keeps working for up to the
 * token's lifetime. Lose the second and they come back on the next
 * refresh. See AuthService.logout and UsersService.setPassword, which
 * do both in that order.
 *
 * Lives in its own file rather than beside a strategy because it is not
 * the property of either transport: REST reads it in SupabaseAuthStrategy
 * and the WebSocket gateway reads it in isLiveStaffSession, and a
 * session evicted on one that survived on the other would make both
 * mechanisms only half true.
 */
export function isIssuedBeforeCutoff(
  issuedAtSeconds: number | undefined,
  cutoff: Date | null,
): boolean {
  if (!cutoff) {
    return false;
  }

  // A token with no `iat` can't be dated, so it can't be shown to
  // predate the cutoff — but an account that has had a password change
  // or a sign-out is exactly where guessing wrong is expensive, so
  // refuse it.
  if (issuedAtSeconds === undefined) {
    return true;
  }

  return issuedAtSeconds < Math.floor(cutoff.getTime() / 1000);
}
