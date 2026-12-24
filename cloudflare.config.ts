import { bindings, defineConfig, defineWorker } from "cf/config";

function resolveCloudflareId(
  envVal: string | undefined,
  fallback: string
): string {
  const value = envVal?.trim();
  // Cloudflare Account/KV IDs are 32-char hex strings; D1 IDs are 36-char UUIDs.
  // Reject any placeholder or malformed env value and fall back to the verified ID.
  if (!value || !/^[0-9a-f-]{32,36}$/i.test(value)) {
    return fallback;
  }
  return value;
}

export default defineConfig({
  accountId: resolveCloudflareId(
    process.env.CLOUDFLARE_ACCOUNT_ID,
    "4768899b6ac00a078937ae4b8dc0853e"
  ),
  worker: defineWorker({
    name: process.env.CLOUDFLARE_WORKER_NAME || "cricscore",
    entrypoint: "vinext/server/fetch-handler",
    compatibilityDate: "2026-12-17",
    compatibilityFlags: ["nodejs_compat"],
    observability: {
      enabled: true,
      logs: {
        enabled: true,
        headSamplingRate: 1,
        invocationLogs: true,
        persist: true,
      },
      traces: {
        enabled: true,
        headSamplingRate: 1,
        persist: true,
      },
    },
    assets: {
      htmlHandling: "none",
      notFoundHandling: "none",
      runWorkerFirst: ["/*", "!/_next/static/*", "!/*/_next/static/*"],
    },
    env: {
      ASSETS: bindings.assets(),
      DB: bindings.d1({
        id: resolveCloudflareId(
          process.env.CLOUDFLARE_D1_DATABASE_ID,
          "47311b8e-5bc3-4310-a785-75bbfb732306"
        ),
        name: process.env.CLOUDFLARE_D1_DATABASE_NAME || "cricscore-db",
      }),
      MEDIA_KV: bindings.kv({
        id: resolveCloudflareId(
          process.env.CLOUDFLARE_KV_NAMESPACE_ID,
          "0af4caea228c4ceba7fc15c9effc9c5d"
        ),
      }),
      // Non-secret public configuration values
      NEXT_PUBLIC_SITE_URL: bindings.text(
        process.env.NEXT_PUBLIC_SITE_URL || "https://cricscore.cricscore-live.workers.dev"
      ),
      NEXT_PUBLIC_SUPABASE_URL: bindings.text(
        process.env.NEXT_PUBLIC_SUPABASE_URL ||
          "https://cgweuhribsxtzawywuaf.supabase.co"
      ),
      // Preserved across local & GitHub CI deploys without hardcoding any JWT literal in git
      ...(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
        ? {
            NEXT_PUBLIC_SUPABASE_ANON_KEY: bindings.text(
              process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
            ),
          }
        : {
            NEXT_PUBLIC_SUPABASE_ANON_KEY: bindings.secret(),
          }),
      // Encrypted Worker secrets (populated via `wrangler secret put` / `--secrets-file`)
      JWT_SECRET: bindings.secret(),
      SUPABASE_SERVICE_ROLE_KEY: bindings.secret(),
    },
  }),
});
