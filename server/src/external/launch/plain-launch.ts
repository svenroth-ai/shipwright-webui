/*
 * A plain session runs no Shipwright skill: the "Plain Claude" action, or a task
 * with no action at all. Everything else a launch can ask for is a 1.0 run.
 */
import type { ParsedLaunchBody } from "./parse-body.js";

export function isPlainLaunch(parsed: ParsedLaunchBody): boolean {
  return (
    (!parsed.actionId || parsed.actionId === "new-plain") &&
    !parsed.phase &&
    parsed.phaseTaskRefRaw === undefined &&
    !parsed.campaignSlug &&
    !parsed.campaignStep &&
    !parsed.masterRun
  );
}
