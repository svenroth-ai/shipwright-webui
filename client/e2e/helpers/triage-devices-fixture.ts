/* The two seeded projects of spec 119 (Triage on phone, tablet and desktop). */
import type { APIRequestContext } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { seedProject, type SeededProject } from "./fixtures";

export const CRIT = "trg-1190a001";
export const HIGH = "trg-1190a002";

const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();

export function seedTriage(p: SeededProject, items: Record<string, unknown>[]): void {
  const dir = path.join(p.path, ".shipwright");
  mkdirSync(dir, { recursive: true });
  const lines = items.map((fields, i) =>
    JSON.stringify({
      event: "append", ts: hoursAgo(i + 1), originalTs: hoursAgo(i + 1), source: "manual", severity: "high",
      kind: "bug", detail: "The export stops after the first page. Reproduce with more than fifty rows.",
      evidencePath: null, runId: null, commit: null, dedupKey: null, status: "triage",
      suggestedPriority: "P1", suggestedDomain: "engineering", statusBy: null, statusReason: null,
      promotedTaskId: null, revisitAt: null, revisitDue: false, amendedBy: null, amendedAt: null,
      ...fields,
    }),
  );
  const head = JSON.stringify({ v: 1, schema: "triage", created: "2026-12-08T00:00:00Z" });
  writeFileSync(path.join(dir, "triage.jsonl"), [head, ...lines].join("\n") + "\n", "utf-8");
}

export async function seedTriageDevices(request: APIRequestContext): Promise<SeededProject[]> {
  const harbor = await seedProject(request, { name: "Harbor demo", adopted: true });
  const docs = await seedProject(request, { name: "Lighthouse docs", adopted: true });
  seedTriage(harbor, [
    { id: CRIT, severity: "critical", title: "Export to spreadsheet drops every row after the first page of results", suggestedPriority: "P0" },
    { id: HIGH, severity: "high", title: "Settings page keeps the old theme until reload" },
    { id: "trg-1190a003", severity: "medium", title: "Add a rate limit header to the media route", kind: "improvement" },
    { id: "trg-1190a004", severity: "low", title: "Tidy the empty state wording", kind: "improvement" },
  ]);
  seedTriage(docs, [{ id: "trg-1190b001", severity: "medium", title: "Broken link in the upgrade guide" }]);
  return [harbor, docs];
}
