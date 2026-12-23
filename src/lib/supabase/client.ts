import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";

let browserClient: SupabaseClient | null = null;

function resolvePublicSupabaseConfig(): { url: string; anonKey: string } | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (
    !url ||
    !anonKey ||
    url.includes("your-project-id") ||
    anonKey.includes("your-supabase")
  ) {
    return null;
  }
  return { url, anonKey };
}

export function isSupabaseBrowserConfigured(): boolean {
  return resolvePublicSupabaseConfig() !== null;
}

/**
 * Creates a cookie-backed `@supabase/ssr` browser client using only public
 * publishable/anon credentials (never service role keys, never localStorage).
 */
export function createClient(): SupabaseClient {
  const cfg = resolvePublicSupabaseConfig();
  if (!cfg) {
    throw new Error(
      "NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY must be configured."
    );
  }
  return createBrowserClient(cfg.url, cfg.anonKey, {
    realtime: {
      params: {
        eventsPerSecond: 10,
      },
    },
  });
}

/**
 * Returns a singleton `@supabase/ssr` browser client when public Supabase env
 * variables are configured, or `null` when running in offline/fallback mode.
 */
export function getSupabaseBrowserClient(): SupabaseClient | null {
  if (!isSupabaseBrowserConfigured()) return null;
  if (!browserClient) {
    browserClient = createClient();
  }
  return browserClient;
}
