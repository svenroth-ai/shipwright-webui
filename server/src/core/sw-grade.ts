/*
 * sw-grade.ts — the control grade of a Shipwright 2.0 project (FR-01.59), from
 * `python -m sw grade --json`, in the shape the 1.0 grade panel already reads.
 * A dimension `sw` did not measure has no bar; nothing is filled in as zero.
 */

import type { ComplianceReadResult } from "./compliance-reader.js";

export const SW_GRADE_ARGS: readonly string[] = ["grade", "--json"];

interface Dimension {
  id: string;
  name: string;
  /** 0..1; null when not measured. */
  score: number | null;
  reason: string;
}

const str = (v: unknown): string => (typeof v === "string" ? v : "");

export function parseSwGrade(stdout: string): ComplianceReadResult {
  let value: Record<string, unknown>;
  try {
    value = JSON.parse(stdout) as Record<string, unknown>;
  } catch {
    return { status: "invalid", reason: "The grade command did not print JSON." };
  }
  if (value?.gradeable === false) return { status: "missing" };
  const { grade, score, dimensions } = value ?? {};
  if (value?.gradeable !== true || typeof grade !== "string" || typeof score !== "number" || !Array.isArray(dimensions)) {
    return { status: "invalid", reason: "The grade report is not in the expected shape." };
  }
  const parts = (dimensions as Array<Partial<Dimension>>).filter(
    (d) => typeof d?.id === "string" && typeof d.name === "string",
  ) as Dimension[];
  const verdict = str(value.verdict);
  // Rounded down, so a score just under a band does not read as that band.
  const shown = Math.floor(score);
  const reasons = Array.isArray(value.reasons) ? value.reasons.filter((r) => typeof r === "string") : [];
  return {
    status: "ok",
    data: {
      grade,
      score: shown,
      verdict,
      generatedAt: "",
      controlVerdictMarkdown: [
        `### Control Grade: **${grade}** (${shown}/100)`,
        `> ${verdict}`,
        ...parts.map((d) => `- **${d.name}:** ${str(d.reason)}`),
        ...reasons.map((r) => `${r}`),
        str(value.limitation),
      ].join("\n\n"),
      ciSecurityMarkdown: "",
      dimensions: parts.map((d) => ({
        key: d.id,
        label: d.name,
        value: str(d.reason),
        pct: typeof d.score === "number" ? Math.floor(d.score * 100) : null,
        doc: "",
      })),
    },
  };
}
