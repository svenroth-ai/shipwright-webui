/*
 * leadwright-state.ts — e2e fixture builder for Leadwright's own state file,
 * `<leadsRoot>/leadwright.json` (schemaVersion 1, contract
 * `schemas/leadwright-state.schema.json` in the Leadwright repo, vendored
 * under `server/src/vendor/leadwright/`). Since assistant-sessions WU B1 the
 * server reads assistants from this file, and its absence is the presence
 * signal every Leadwright surface keys on.
 *
 * The e2e specs used to write a hand-rolled org-chart.json; they now describe
 * their assistants with the same small shape and this helper renders the full
 * record the vendored schema requires.
 */

export const LEADWRIGHT_STATE_FILE = "leadwright.json";

export interface E2eAssistant {
  name: string;
  watcherFocus?: string;
  reports_to?: string | null;
  stage?: "watches" | "proposes" | "acts";
  status?: "active" | "inactive";
  /** Cron schedule; omit for the default hourly schedule. */
  schedule?: string;
}

function assistantRecord(id: string, a: E2eAssistant) {
  return {
    rev: 1,
    name: a.name,
    skill: id,
    watcherFocus: a.watcherFocus,
    reports_to: a.reports_to ?? null,
    stage: a.stage ?? "watches",
    wake: { schedule: a.schedule ?? "0 * * * *" },
    output: { name: `${id} output` },
    budget: { window: "rolling-7d" },
    // Relative to the assistant's own folder <leadsRoot>/<id>/, as Leadwright resolves it (WU 10).
    learnings_path: "learnings.md",
    max_concurrent_tasks: 1,
    model: "balanced",
    status: a.status ?? "active",
  };
}

/** Serialised leadwright.json holding exactly `assistants` (may be empty). */
export function leadwrightStateJson(assistants: Record<string, E2eAssistant>): string {
  const records: Record<string, unknown> = {};
  for (const [id, a] of Object.entries(assistants)) records[id] = assistantRecord(id, a);
  return JSON.stringify({ schemaVersion: 1, assistants: records }, null, 2);
}
