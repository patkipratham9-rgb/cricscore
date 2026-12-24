export const SITE_NAME = "CricScore";
export const SITE_TAGLINE = "Live Tournament, Broadcast Scoring & Franchise Auction";

export function getSiteUrl(): string {
  const raw =
    process.env.NEXT_PUBLIC_APP_URL ||
    "https://cricscore.cricscore-live.workers.dev";
  return raw.replace(/\/+$/, "");
}

export function buildCanonicalUrl(pathname: string): string {
  const base = getSiteUrl();
  const normalized = pathname.startsWith("/") ? pathname : `/${pathname}`;
  return `${base}${normalized}`;
}

export function buildOrganizationJsonLd() {
  const siteUrl = getSiteUrl();
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": ["Organization", "SportsOrganization"],
        "@id": `${siteUrl}/#organization`,
        name: SITE_NAME,
        url: siteUrl,
        sport: "Cricket",
        description:
          "Multi-role sports tournament management, live ball-by-ball broadcast scoring, and real-time franchise auction platform.",
        logo: {
          "@type": "ImageObject",
          url: `${siteUrl}/images/cricscore-logo.webp`,
          width: 512,
          height: 512,
        },
        contactPoint: [
          {
            "@type": "ContactPoint",
            contactType: "tournament operations",
            url: `${siteUrl}/contact`,
            availableLanguage: ["English"],
          },
        ],
      },
      {
        "@type": "WebSite",
        "@id": `${siteUrl}/#website`,
        name: SITE_NAME,
        url: siteUrl,
        publisher: { "@id": `${siteUrl}/#organization` },
      },
    ],
  };
}
