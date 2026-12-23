"use client";

import { useState } from "react";
import { ChevronDown, ShieldCheck } from "lucide-react";

export type DisclosureVariant =
  | "signup"
  | "player-registration"
  | "contact"
  | "team-onboarding";

const DISCLOSURE_COPY: Record<
  DisclosureVariant,
  { summary: string; bullets: string[]; footer: string }
> = {
  signup: {
    summary: "Why we need this data",
    bullets: [
      "Email & auth credentials: JWT session issuance, bcrypt-12 verification, account recovery, and transactional alerts.",
      "Role metadata & DOB: server-side RBAC, PostgreSQL Row Level Security (RLS), and under-18 guardian compliance.",
    ],
    footer: "Stored encrypted at rest; transmitted over TLS 1.3.",
  },
  "player-registration": {
    summary: "Why we need this data",
    bullets: [
      "Identity, DOB & contact info: auction pool verification, minor guardian compliance, and squad selection notifications.",
      "Playing profile & headshot: magic-byte validated portrait served on the Live Auction stage and Franchise Portal.",
    ],
    footer: "Stored encrypted at rest; transmitted over TLS 1.3.",
  },
  contact: {
    summary: "Why we need this data",
    bullets: [
      "Name, email & inquiry text: tournament operations ticket routing, status tracking, and administrator replies.",
      "Turnstile token & IP rate limit: automated bot prevention without third-party ad tracking.",
    ],
    footer: "Stored encrypted at rest; transmitted over TLS 1.3.",
  },
  "team-onboarding": {
    summary: "Why we need this data",
    bullets: [
      "Franchise principal & login credentials: bcrypt-12 hashed portal sign-in, role-scoped Team RBAC, and purse auditing.",
      "Team crest & roster metadata: broadcast scoreboards and auction ledger reconciliation.",
    ],
    footer: "Stored encrypted at rest; transmitted over TLS 1.3.",
  },
};

export function DataUsageDisclosure({
  variant,
  defaultOpen = false,
}: {
  variant: DisclosureVariant;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const copy = DISCLOSURE_COPY[variant];

  return (
    <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] text-[11px] text-[#475569]">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left font-semibold text-[#334155] transition hover:text-[#1D4ED8]"
      >
        <span className="inline-flex items-center gap-1.5">
          <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#059669]" />
          <span>{copy.summary}</span>
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-[#64748B] transition-transform ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open && (
        <div className="space-y-1.5 border-t border-[#E2E8F0] px-3 py-2.5 leading-relaxed">
          {copy.bullets.map((line) => (
            <p key={line}>{line}</p>
          ))}
          <p className="font-mono text-[10px] font-semibold text-[#059669]">
            {copy.footer}
          </p>
        </div>
      )}
    </div>
  );
}
