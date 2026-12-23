"use client";

import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { isMinorAge } from "@/lib/compliance";

interface LegalAgeConsentFieldsProps {
  showDobInput?: boolean;
  dateOfBirth: string;
  onDateOfBirthChange?: (dob: string) => void;
  age?: number | null;
  acceptedTerms: boolean;
  onAcceptedTermsChange: (checked: boolean) => void;
  guardianConsent: boolean;
  onGuardianConsentChange: (checked: boolean) => void;
  guardianEmail: string;
  onGuardianEmailChange: (email: string) => void;
}

export function LegalAgeConsentFields({
  showDobInput = false,
  dateOfBirth,
  onDateOfBirthChange,
  age = null,
  acceptedTerms,
  onAcceptedTermsChange,
  guardianConsent,
  onGuardianConsentChange,
  guardianEmail,
  onGuardianEmailChange,
}: LegalAgeConsentFieldsProps) {
  const minor = isMinorAge(dateOfBirth, age);

  return (
    <div className="space-y-3">
      {showDobInput && onDateOfBirthChange && (
        <div>
          <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-[#334155]">
            Date of Birth *
          </label>
          <input
            type="date"
            required
            max={new Date().toISOString().slice(0, 10)}
            value={dateOfBirth}
            onChange={(e) => onDateOfBirthChange(e.target.value)}
            className="broadcast-input font-mono text-xs"
          />
        </div>
      )}

      {/* Under-18 Minor Warning & Verifiable Parent/Guardian Consent */}
      {minor && (
        <div className="space-y-3 rounded-lg border border-[#EA580C]/45 bg-[#EA580C]/10 p-3.5 text-xs">
          <div className="flex items-start gap-2 text-[#9A3412]">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#EA580C]" />
            <div className="space-y-0.5">
              <p className="font-bold text-[#9A3412]">
                Under-18 Parent or Legal Guardian Consent Required
              </p>
              <p className="text-[11px] leading-relaxed text-[#7C2D12]">
                Minor accounts require verifiable parent or legal guardian
                consent before personal data is processed or published on
                tournament portals.
              </p>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#7C2D12]">
              Parent / Legal Guardian Contact Email *
            </label>
            <input
              type="email"
              required={minor}
              value={guardianEmail}
              onChange={(e) => onGuardianEmailChange(e.target.value)}
              placeholder="guardian@example.com"
              className="broadcast-input bg-[#FFFFFF] text-xs"
            />
          </div>

          <label className="flex cursor-pointer items-start gap-2 text-[11px] leading-relaxed text-[#7C2D12]">
            <input
              type="checkbox"
              required={minor}
              checked={guardianConsent}
              onChange={(e) => onGuardianConsentChange(e.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0 accent-[#EA580C]"
            />
            <span>
              I confirm that a parent or legal guardian has reviewed this
              submission and grants verifiable consent to process the minor
              applicant&apos;s data.
            </span>
          </label>
        </div>
      )}

      {/* Pre-Submission Terms & Privacy Policy Acceptance */}
      <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-3 text-xs leading-relaxed text-[#334155]">
        <input
          type="checkbox"
          required
          checked={acceptedTerms}
          onChange={(e) => onAcceptedTermsChange(e.target.checked)}
          className="mt-0.5 h-4 w-4 shrink-0 accent-[#1D4ED8]"
        />
        <span>
          I have read and agree to the{" "}
          <Link
            href="/terms"
            target="_blank"
            className="font-bold text-[#1D4ED8] hover:underline"
          >
            Terms &amp; Conditions
          </Link>{" "}
          and{" "}
          <Link
            href="/privacy"
            target="_blank"
            className="font-bold text-[#1D4ED8] hover:underline"
          >
            Privacy Policy
          </Link>
          .
        </span>
      </label>
    </div>
  );
}
