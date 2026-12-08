/*
 * A running pipeline in a seeded project: one finished phase, one waiting to be
 * launched. The server reads `shipwright_run_config.json` off disk, so this is
 * the production read path.
 */
import fs from "node:fs";
import path from "node:path";

export const PIPELINE_RUN_ID = "run-1160abcd";

export function seedPipeline(projectPath: string): void {
  const phase = (id: string, name: string, status: string, prerequisites: string[]) => ({
    phaseTaskId: id,
    phase: name,
    splitId: null,
    sessionUuid: `11111111-2222-4333-8444-${id.slice(-4).padStart(12, "0")}`,
    version: 1,
    status,
    title: `Run / ${name}`,
    slashCommand: `/shipwright-${name}`,
    prerequisites,
    executionCount: status === "done" ? 1 : 0,
    createdAt: "2026-07-09T08:00:00.000Z",
  });
  fs.writeFileSync(
    path.join(projectPath, "shipwright_run_config.json"),
    JSON.stringify({
      schemaVersion: 2,
      runId: PIPELINE_RUN_ID,
      scope: "full_app",
      autonomy: "guided",
      mode: "multi_session",
      deploy_target: "none",
      pipeline: ["project", "design", "plan", "build"],
      runConditions: { securityEnabled: false, splitMode: null, aikidoClientIdPresent: false },
      splits_frozen: [],
      status: "in_progress",
      completed_phase_task_ids: ["ptk-aaaa"],
      phase_tasks: [
        phase("ptk-aaaa", "project", "done", []),
        phase("ptk-bbbb", "design", "awaiting_launch", ["ptk-aaaa"]),
      ],
      created_at: "2026-07-09T08:00:00.000Z",
      updated_at: new Date().toISOString(),
    }),
    "utf-8",
  );
}
