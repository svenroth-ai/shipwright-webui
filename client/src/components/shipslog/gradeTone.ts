/*
 * Tones of the Ship's-Log grade card. The grade letter uses the same mapping as
 * ComplianceGradeBadge (FR-01.43: A green, B amber, C and below red); a
 * dimension uses the dashboard's own verdict, which compliance-dimensions.ts
 * carries as `pct` (100 / 60 / 25, null = unrecognised). It is a verdict, not a
 * measured percentage, so it is never printed as a number.
 */

export type Tone = "ok" | "warn" | "err" | "none";

export function gradeTone(grade: string): Tone {
  const letter = grade.charAt(0).toUpperCase();
  if (letter === "A") return "ok";
  if (letter === "B") return "warn";
  return "err";
}

export function dimensionState(pct: number | null): Tone {
  if (pct == null) return "none";
  if (pct >= 100) return "ok";
  return pct >= 60 ? "warn" : "err";
}

export const DIMENSION_WORD: Record<Tone, string> = {
  ok: "OK",
  warn: "Warning",
  err: "Failing",
  none: "Unknown",
};
