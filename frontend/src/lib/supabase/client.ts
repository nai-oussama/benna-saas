import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

/**
 * The browser's Supabase client. Holds the staff session and, crucially,
 * keeps it alive.
 *
 * This exists for exactly three jobs, and does none of the app's own
 * work:
 *
 *   1. **Persist the session.** It writes to localStorage under its own
 *      key, so a reload finds the session already there.
 *   2. **Refresh it.** Supabase access tokens last an hour, where the
 *      old self-signed ones lasted twelve. Nothing in this app renews
 *      them; the client does, in the background, before expiry.
 *   3. **Pick the session out of a redirect URL.** Confirmation and
 *      password-reset links come back from Supabase with the session in
 *      the URL fragment. `detectSessionInUrl` consumes it, establishes
 *      the session and strips the fragment, which is what makes the
 *      verify-email and reset-password pages work at all.
 *
 * Sign-in itself deliberately does **not** go through here — it is
 * proxied through our API (see authApi.login), so the per-account
 * throttle, the audit log and the EmailNotVerified error code all keep
 * working. The session that comes back is handed to `setSession` and
 * this client takes over from there.
 *
 * The anon key is public by design: it identifies the project, it does
 * not authorize anything. Authorization is the access token, and every
 * decision about it is made server-side against the `users` table.
 */
let client: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient {
  if (client) {
    return client;
  }

  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    throw new Error(
      "NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY must be set. " +
        "Copy them from your Supabase project's API settings into .env.local.",
    );
  }

  client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      // Supabase's confirmation and recovery links use the implicit
      // flow, putting the session in the URL fragment. PKCE would need
      // a code exchange on a route we do not have, and would break the
      // "open the email on a different device" case that these links
      // exist to support.
      flowType: "implicit",
      storageKey: "restaurant_saas.supabase_auth",
    },
  });

  return client;
}
