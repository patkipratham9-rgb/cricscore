/**
 * Runtime Cloudflare Workers binding accessor.
 * Resolves `cloudflare:workers` natively inside workerd (vinext / Cloudflare Workers)
 * and safely returns `null` when running locally under Node.js (`next dev`/`next start`).
 */

export interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results?: T[]; success: boolean }>;
  run(): Promise<{ success: boolean }>;
}

export interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatementLike;
  exec?(query: string): Promise<unknown>;
}

export interface KVNamespaceLike {
  get(key: string, type: "arrayBuffer"): Promise<ArrayBuffer | null>;
  get(key: string, type?: "text"): Promise<string | null>;
  getWithMetadata<M = Record<string, unknown>>(
    key: string,
    type: "arrayBuffer"
  ): Promise<{ value: ArrayBuffer | null; metadata: M | null }>;
  put(
    key: string,
    value: string | ArrayBuffer | ArrayBufferView | ReadableStream,
    options?: { metadata?: Record<string, unknown>; expirationTtl?: number }
  ): Promise<void>;
  delete(key: string): Promise<void>;
}

export interface CloudflareWorkerEnv {
  DB?: D1DatabaseLike;
  MEDIA_KV?: KVNamespaceLike;
  JWT_SECRET?: string;
  NEXT_PUBLIC_SITE_URL?: string;
  TURNSTILE_SECRET_KEY?: string;
  NEXT_PUBLIC_TURNSTILE_SITE_KEY?: string;
  FORCE_SECURE_COOKIES?: string;
}

let cachedEnv: CloudflareWorkerEnv | null | undefined = undefined;

export async function getCloudflareEnv(): Promise<CloudflareWorkerEnv | null> {
  if (cachedEnv !== undefined) {
    return cachedEnv;
  }
  try {
    const spec = `cloudflare:${"workers"}`;
    const mod = (await import(
      /* webpackIgnore: true */ /* @vite-ignore */ spec
    )) as { env?: CloudflareWorkerEnv };
    cachedEnv = mod?.env ?? null;
    return cachedEnv;
  } catch {
    cachedEnv = null;
    return null;
  }
}
