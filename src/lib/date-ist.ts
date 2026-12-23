export const IST_TIMEZONE = "Asia/Kolkata";

function toValidDate(input: string | Date | number): Date | null {
  const date = input instanceof Date ? input : new Date(input);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * Formats a timestamp into Indian Standard Time (IST, Asia/Kolkata, UTC+05:30).
 */
export function formatDateTimeIST(
  input: string | Date | number,
  options?: { includeSeconds?: boolean; short?: boolean }
): string {
  const date = toValidDate(input);
  if (!date) return typeof input === "string" ? input : "-";

  const formatted = new Intl.DateTimeFormat("en-IN", {
    timeZone: IST_TIMEZONE,
    day: "2-digit",
    month: "short",
    ...(options?.short ? {} : { year: "numeric" }),
    hour: "2-digit",
    minute: "2-digit",
    ...(options?.includeSeconds ? { second: "2-digit" } : {}),
    hour12: true,
  }).format(date);

  return `${formatted} IST`;
}

/**
 * Formats a calendar date in Indian Standard Time (Asia/Kolkata).
 */
export function formatDateIST(
  input: string | Date | number,
  options?: { includeYear?: boolean }
): string {
  const date = toValidDate(input);
  if (!date) return typeof input === "string" ? input : "-";

  return new Intl.DateTimeFormat("en-IN", {
    timeZone: IST_TIMEZONE,
    day: "2-digit",
    month: "short",
    ...(options?.includeYear ? { year: "numeric" } : {}),
  }).format(date);
}
