/*
 * sw-status-parse.ts — what `sw status --json` must look like before the WebUI
 * shows it: the schema version and the fields the board, Inbox and Triage
 * render. Used for a fresh read and for a snapshot kept on disk.
 */
import type { SwStatus } from "./sw-status-reader.js";

export const SW_STATUS_SCHEMA_VERSION = 1;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
// The board renders these fields, so a wrong type is refused here and not in the browser.
const text = (v: unknown): boolean => v === null || v === undefined || typeof v === "string";
const texts = (...values: unknown[]): boolean => values.every(text);
const stringList = (v: unknown): boolean => Array.isArray(v) && v.every((x) => typeof x === "string");
const isDelivery = (v: unknown): boolean =>
  v === null || v === undefined || (isObject(v) && texts(v.status, v.date, v.revision));
const isChange = (v: unknown): boolean =>
  isObject(v) &&
  typeof v.id === "string" &&
  texts(v.intent, v.next_step, v.reason, v.stop, v.unavailable) &&
  (v.open_decisions === null || v.open_decisions === undefined || Array.isArray(v.open_decisions)) &&
  isDelivery(v.delivery);
const MEMBER_STATES: readonly unknown[] = ["delivered", "under way", "waits", "can start now"];
const isMember = (v: unknown): boolean =>
  isObject(v) &&
  typeof v.id === "string" &&
  typeof v.intent === "string" &&
  stringList(v.depends_on) &&
  MEMBER_STATES.includes(v.state) &&
  (v.missing_predecessors === undefined || stringList(v.missing_predecessors)) &&
  texts(v.stop, v.unavailable, v.reason);
const isCampaign = (v: unknown): boolean =>
  isObject(v) && typeof v.id === "string" && Array.isArray(v.changes) && v.changes.every(isMember);

/** The value as a status export; throws a plain sentence when it is none. */
export function checkSwStatus(value: unknown): SwStatus {
  const status = value as Partial<SwStatus> | null;
  if (status?.schema_version !== SW_STATUS_SCHEMA_VERSION) {
    throw new Error(
      `The status export has schema version ${String(status?.schema_version)}; this WebUI reads version ${SW_STATUS_SCHEMA_VERSION}.`,
    );
  }
  const campaigns: unknown = status.campaigns;
  if (
    !Array.isArray(status.changes) ||
    !status.changes.every(isChange) ||
    (campaigns !== undefined && !(Array.isArray(campaigns) && campaigns.every(isCampaign)))
  ) {
    throw new Error("The status export is not in the expected shape.");
  }
  return status as SwStatus;
}

export function parseSwStatus(stdout: string): SwStatus {
  let value: unknown;
  try {
    value = JSON.parse(stdout);
  } catch {
    throw new Error("The status command did not print JSON.");
  }
  return checkSwStatus(value);
}
