import type { NextConfig } from "next";

const CSP_DIRECTIVES = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://www.googletagmanager.com https://challenges.cloudflare.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com data:",
  "img-src 'self' data: blob: https:",
  "media-src 'self'",
  "connect-src 'self' https://www.google-analytics.com https://challenges.cloudflare.com",
  "frame-src https://challenges.cloudflare.com",
  "worker-src 'self'",
  "manifest-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join("; ");

const nextConfig: NextConfig = {
  poweredByHeader: false,
  productionBrowserSourceMaps: false,
  reactStrictMode: true,
  compiler: {
    removeConsole: true,
  },
  webpack: (config, { dev, isServer }) => {
    if (!dev && !isServer) {
      // Strip all source maps and normalize module/chunk IDs to opaque hashes in client bundles
      config.devtool = false;
      if (config.optimization) {
        config.optimization.moduleIds = "deterministic";
        config.optimization.chunkIds = "deterministic";
      }
    }
    return config;
  },
  images: {
    formats: ["image/avif", "image/webp"],
  },
  redirects: async () => [
    // Permanent 301 SEO Redirects for canonical URL consolidation
    {
      source: "/scores",
      destination: "/dashboard",
      statusCode: 301,
    },
    {
      source: "/live",
      destination: "/dashboard",
      statusCode: 301,
    },
    {
      source: "/schedule",
      destination: "/dashboard",
      statusCode: 301,
    },
    {
      source: "/standings",
      destination: "/dashboard",
      statusCode: 301,
    },
    {
      source: "/matches",
      destination: "/dashboard",
      statusCode: 301,
    },
    {
      source: "/signin",
      destination: "/login",
      statusCode: 301,
    },
    {
      source: "/register",
      destination: "/login",
      statusCode: 301,
    },
    {
      source: "/signup",
      destination: "/login",
      statusCode: 301,
    },
    {
      source: "/player-registration",
      destination: "/register-player",
      statusCode: 301,
    },
    {
      source: "/privacy-policy",
      destination: "/privacy",
      statusCode: 301,
    },
    {
      source: "/terms-and-conditions",
      destination: "/terms",
      statusCode: 301,
    },
    {
      source: "/tos",
      destination: "/terms",
      statusCode: 301,
    },
    {
      source: "/contact-us",
      destination: "/contact",
      statusCode: 301,
    },
    {
      source: "/support",
      destination: "/contact",
      statusCode: 301,
    },
  ],
  headers: async () => [
    {
      source: "/(.*)",
      headers: [
        { key: "Content-Security-Policy", value: CSP_DIRECTIVES },
        {
          key: "Strict-Transport-Security",
          value: "max-age=63072000; includeSubDomains; preload",
        },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
        { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
        { key: "Origin-Agent-Cluster", value: "?1" },
        { key: "X-DNS-Prefetch-Control", value: "off" },
        { key: "X-Permitted-Cross-Domain-Policies", value: "none" },
        { key: "X-Download-Options", value: "noopen" },
        {
          key: "Permissions-Policy",
          value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
        },
      ],
    },
  ],
};

export default nextConfig;
