import type { Metadata } from "next";
import { LoginClient } from "@/components/LoginClient";
import { buildCanonicalUrl } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Sign In & Role Access Portal",
  description:
    "Sign in securely to CricScore with bcrypt-hashed credentials, Cloudflare Turnstile anti-bot checks, brute-force lockout protection, and Admin TOTP 2FA.",
  alternates: {
    canonical: buildCanonicalUrl("/login"),
  },
};

export default function LoginPage() {
  return <LoginClient />;
}
