import type { Metadata, Viewport } from "next";
import { Analytics } from "@/components/Analytics";
import { CookieConsentProvider } from "@/components/CookieConsent";
import { GuestLoginPrompt } from "@/components/GuestLoginPrompt";
import { JsonLd } from "@/components/JsonLd";
import { MotionProvider } from "@/components/MotionProvider";
import { SecurityShield } from "@/components/SecurityShield";
import { ThemeProvider } from "@/components/ThemeProvider";
import {
  buildOrganizationJsonLd,
  getSiteUrl,
  SITE_NAME,
  SITE_TAGLINE,
} from "@/lib/seo";
import "./globals.css";

const siteUrl = getSiteUrl();
const googleVerification =
  process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION || undefined;

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F4F6FA" },
    { media: "(prefers-color-scheme: dark)", color: "#090D16" },
  ],
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: `${SITE_NAME} · ${SITE_TAGLINE}`,
    template: `%s | ${SITE_NAME}`,
  },
  description:
    "Multi-role sports tournament management, live ball-by-ball broadcast scoring, and real-time franchise auction platform.",
  keywords: [
    "live cricket scoring",
    "tournament management",
    "sports broadcast scoreboard",
    "franchise player auction",
    "points table NRR",
    "CricScore",
  ],
  authors: [{ name: SITE_NAME }],
  creator: SITE_NAME,
  publisher: SITE_NAME,
  verification: googleVerification ? { google: googleVerification } : undefined,
  openGraph: {
    type: "website",
    locale: "en_US",
    url: siteUrl,
    siteName: SITE_NAME,
    title: `${SITE_NAME} · ${SITE_TAGLINE}`,
    description:
      "Watch live ball-by-ball tournament scores, Run vs Over graphs, standings, and real-time franchise auctions.",
    images: [
      {
        url: "/opengraph-image",
        width: 1200,
        height: 630,
        alt: `${SITE_NAME} Daylight Stadium Broadcast`,
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: `${SITE_NAME} · ${SITE_TAGLINE}`,
    description:
      "Real-time tournament scoring, broadcast animations, and live franchise auctions.",
    images: ["/opengraph-image"],
  },
  robots: {
    index: true,
    follow: true,
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="preconnect"
          href="https://fonts.gstatic.com"
          crossOrigin="anonymous"
        />
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=JetBrains+Mono:wght@500;600;700;800&family=Space+Grotesk:wght@600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="min-h-[100dvh] bg-[#F4F6FA] pb-[env(safe-area-inset-bottom)] font-sans text-sm text-[#0F172A] sm:text-base">
        <JsonLd data={buildOrganizationJsonLd()} />
        <SecurityShield />
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          disableTransitionOnChange
        >
          <CookieConsentProvider>
            <Analytics />
            <MotionProvider>{children}</MotionProvider>
            <GuestLoginPrompt />
          </CookieConsentProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
