import { createServerClient } from "@supabase/ssr";
import {
  createClient as createAdminClient,
  type SupabaseClient,
} from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { shouldUseSecureCookie } from "@/lib/security/jwt";

let serverAdminClient: SupabaseClient | null = null;

function resolveSupabaseUrl(): string | undefined {
  return process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
}

function resolveSupabaseAnonKey(): string | undefined {
  return process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
}

/**
 * True when public Supabase URL + anon/publishable key are configured for
 * `@supabase/ssr` cookie-based user authentication.
 */
export function isSupabaseAuthConfigured(): boolean {
  const url = resolveSupabaseUrl();
  const anonKey = resolveSupabaseAnonKey();
  return Boolean(
    url &&
      anonKey &&
      !url.includes("your-project-id") &&
      !anonKey.includes("your-supabase")
  );
}

/**
 * True when server-side Supabase URL + service-role key are configured for
 * privileged server-only database and Storage operations.
 */
export function isSupabaseServerConfigured(): boolean {
  const url = resolveSupabaseUrl();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return Boolean(
    url &&
      serviceKey &&
      !url.includes("your-project-id") &&
      !serviceKey.includes("your-supabase")
  );
}

/**
 * Creates a request-scoped `@supabase/ssr` server client that reads and writes
 * hardened HTTP-only, SameSite=Strict cookies via `next/headers`.
 * Always call `supabase.auth.getUser()` (never `getSession()`) for auth checks.
 */
export async function createClient(options?: {
  readOnlyCookies?: boolean;
}): Promise<SupabaseClient | null> {
  if (!isSupabaseAuthConfigured()) return null;

  const cookieStore = await cookies();
  const secure = shouldUseSecureCookie();
  const readOnlyCookies = Boolean(options?.readOnlyCookies);

  return createServerClient(resolveSupabaseUrl()!, resolveSupabaseAnonKey()!, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        if (readOnlyCookies) {
          // Strict Admin routes must never silently refresh/persist rotated tokens
          return;
        }
        try {
          for (const { name, value, options: cookieOpts } of cookiesToSet) {
            cookieStore.set(name, value, {
              ...cookieOpts,
              httpOnly: true,
              sameSite: "strict",
              secure,
            });
          }
        } catch {
          // Server Components cannot mutate cookies directly; middleware refreshes tokens.
        }
      },
    },
  });
}

/**
 * Server-only privileged Supabase client using `SUPABASE_SERVICE_ROLE_KEY`.
 * Never import this module from client components.
 */
export function getSupabaseServerClient(): SupabaseClient | null {
  if (!isSupabaseServerConfigured()) return null;
  if (!serverAdminClient) {
    serverAdminClient = createAdminClient(
      resolveSupabaseUrl()!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
        },
      }
    );
  }
  return serverAdminClient;
}
