import { bindings, defineConfig, defineWorker } from "cf/config";

export default defineConfig({
  accountId: process.env.CLOUDFLARE_ACCOUNT_ID || "YOUR_CLOUDFLARE_ACCOUNT_ID",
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
        id: process.env.CLOUDFLARE_D1_DATABASE_ID || "YOUR_D1_DATABASE_ID",
        name: process.env.CLOUDFLARE_D1_DATABASE_NAME || "cricscore-db",
      }),
      MEDIA_KV: bindings.kv({
        id: process.env.CLOUDFLARE_KV_NAMESPACE_ID || "YOUR_KV_NAMESPACE_ID",
      }),
      NEXT_PUBLIC_SITE_URL: bindings.text(
        process.env.NEXT_PUBLIC_SITE_URL || "https://your-worker.workers.dev"
      ),
      JWT_SECRET: bindings.secret(),
    },
  }),
});
