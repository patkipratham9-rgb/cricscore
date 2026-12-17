/**
 * Escapes a single CSV cell value per RFC 4180 and neutralizes spreadsheet
 * formula injection characters (=, +, -, @, tab, CR).
 */
export function escapeCsvCell(
  value: string | number | boolean | null | undefined
): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}
