const SIMPLE_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Computes exact age in full years from an ISO date-of-birth string (`YYYY-MM-DD`).
 */
export function calculateExactAge(
  dobIso?: string | null,
  fallbackAge?: number | null
): number | null {
  if (dobIso && dobIso.trim().length > 0) {
    const parsed = new Date(dobIso);
    if (!Number.isNaN(parsed.getTime())) {
      const now = new Date();
      let years = now.getFullYear() - parsed.getFullYear();
      const monthDiff = now.getMonth() - parsed.getMonth();
      if (monthDiff < 0 || (monthDiff === 0 && now.getDate() < parsed.getDate())) {
        years -= 1;
      }
      if (years >= 1 && years <= 120) {
        return years;
      }
    }
  }
  if (typeof fallbackAge === "number" && Number.isFinite(fallbackAge) && fallbackAge >= 1 && fallbackAge <= 120) {
    return Math.floor(fallbackAge);
  }
  return null;
}

export function isMinorAge(
  dobIso?: string | null,
  fallbackAge?: number | null
): boolean {
  const years = calculateExactAge(dobIso, fallbackAge);
  return years !== null && years < 18;
}

export interface ComplianceCheckInput {
  acceptedTerms?: boolean;
  dateOfBirth?: string | null;
  age?: number | null;
  guardianConsent?: boolean;
  guardianEmail?: string | null;
  requireAgeOrDob?: boolean;
}

export type ComplianceCheckResult =
  | { ok: true; age: number | null; isMinor: boolean }
  | { ok: false; error: string };

/**
 * Shared frontend + backend compliance validator enforcing:
 * 1. Explicit Terms & Conditions + Privacy Policy acceptance.
 * 2. Valid Date of Birth / age confirmation (when required).
 * 3. Under-18 verifiable parent/guardian consent acknowledgment + guardian email.
 */
export function validateComplianceSubmission(
  input: ComplianceCheckInput
): ComplianceCheckResult {
  if (input.acceptedTerms !== true) {
    return {
      ok: false,
      error: "You must accept the Terms & Conditions and Privacy Policy before submitting.",
    };
  }

  const computedAge = calculateExactAge(input.dateOfBirth, input.age);
  if (input.requireAgeOrDob && computedAge === null) {
    return {
      ok: false,
      error: "Please enter a valid Date of Birth or age to continue.",
    };
  }

  const minor = computedAge !== null && computedAge < 18;
  if (minor) {
    if (input.guardianConsent !== true) {
      return {
        ok: false,
        error:
          "Users under 18 require Parent or Legal Guardian consent acknowledgment before personal data is processed.",
      };
    }
    const email = (input.guardianEmail || "").trim();
    if (!SIMPLE_EMAIL_REGEX.test(email)) {
      return {
        ok: false,
        error:
          "A valid Parent or Legal Guardian contact email is required for applicants under 18.",
      };
    }
  }

  return { ok: true, age: computedAge, isMinor: minor };
}
