/*
 * A plain session runs no Shipwright skill: the "Plain Claude" action, or a task
 * with no action at all. "New campaign" of a 2.0 project runs none either and is
 * launched the same way. Everything else a launch can ask for is a 1.0 run.
 */
import { CAMPAIGN_ACTION_ID } from "../../core/sw-actions.js";
import type { ParsedLaunchBody } from "./parse-body.js";

export function isPlainLaunch(parsed: ParsedLaunchBody): boolean {
  return (
    (!parsed.actionId || parsed.actionId === "new-plain" || parsed.actionId === CAMPAIGN_ACTION_ID) &&
    !parsed.phase &&
    parsed.phaseTaskRefRaw === undefined &&
    !parsed.campaignSlug &&
    !parsed.campaignStep &&
    !parsed.masterRun
  );
}
