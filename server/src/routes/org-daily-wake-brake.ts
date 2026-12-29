import type { LeadwrightItem } from "../core/leadwright-state-items.js";

/** Recognise only the daemon's record-free daily wake notice, including historical limits. */
export function dailyWakeBrake(item: LeadwrightItem): { resumesAt: string } | undefined {
  if (item.kind !== "brake" || item.ref !== undefined || item.sessionTaskId !== undefined) return undefined;
  const prefix = `${item.assistant} reached `;
  if (!item.reason?.startsWith(prefix)) return undefined;
  const match = /^(\d+) wakes today \((\d{4}-\d{2}-\d{2})\); automatic starts pause until local midnight; eligible work stays pending$/.exec(item.reason.slice(prefix.length));
  if (!match) return undefined;
  const at = new Date(item.at);
  if (!Number.isFinite(at.getTime())) return undefined;
  const day = `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`;
  if (day !== match[2]) return undefined;
  const midnight = new Date(at);
  midnight.setDate(midnight.getDate() + 1);
  midnight.setHours(0, 0, 0, 0);
  return { resumesAt: midnight.toISOString() };
}
