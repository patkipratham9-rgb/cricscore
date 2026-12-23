"use client";

import Script from "next/script";
import { useCookieConsent } from "@/components/CookieConsent";

export function Analytics() {
  const { consent, hasConsented } = useCookieConsent();
  const gaId = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;

  // Strictly gate optional analytics scripts behind explicit opt-in consent
  if (!hasConsented || !consent.analytics) return null;
  if (!gaId || gaId.trim().length === 0) return null;

  return (
    <>
      <Script
        src={`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(gaId)}`}
        strategy="afterInteractive"
      />
      <Script id="cricscore-ga4-init" strategy="afterInteractive">
        {`
          window.dataLayer = window.dataLayer || [];
          function gtag(){dataLayer.push(arguments);}
          gtag('js', new Date());
          gtag('config', '${gaId.replace(/'/g, "")}', {
            anonymize_ip: true,
            page_path: window.location.pathname,
          });
        `}
      </Script>
    </>
  );
}
