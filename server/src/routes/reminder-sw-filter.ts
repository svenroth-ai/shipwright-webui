/*
 * Reminders stay for every project. The parked triage rows in the same answer
 * come from the 1.0 triage log, so a Shipwright 2.0 project does not report them.
 */
import { shipwrightVersionOf } from "../core/shipwright-version.js";
import type { ReminderDueResult } from "../core/reminder-cli-runner.js";

interface Projects {
  getAll(): { path: string; settings?: { shipwrightVersion?: "1.0" | "2.0" } }[];
}

export function withoutSwTriage(
  projects: Projects,
  readDue: (projectPath: string) => Promise<ReminderDueResult>,
): (projectPath: string) => Promise<ReminderDueResult> {
  return async (projectPath) => {
    const result = await readDue(projectPath);
    const project = projects.getAll().find((p) => p.path === projectPath);
    if (result.kind !== "ok" || shipwrightVersionOf(project?.settings) !== "2.0") return result;
    const items = result.view.items.filter((item) => item.kind !== "triage");
    return { ...result, view: { ...result.view, items, triageError: null } };
  };
}
