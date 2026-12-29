import type { LeadwrightItem } from "../core/leadwright-state-items.js";

export const DAILY_NOTICE_ACK_USAGE = "item approve <item id> --if-match <rev> [--reason <text>] (daily notice acknowledgement supported)";

/** Mirror Leadwright's typed daily notice and the exact legacy producer wording. */
function dailyWakeDay(item: LeadwrightItem): string | undefined {
  if (item.kind !== "brake" || item.sessionTaskId !== undefined) return undefined;
  if (item.ref !== undefined) {
    return item.notice === true ? /^wake-day:(\d{4}-\d{2}-\d{2})$/.exec(item.ref)?.[1] : undefined;
  }
  const at = new Date(item.at);
  if (!Number.isFinite(at.getTime())) return undefined;
  const day = `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`;
  if (item.reason === `${item.assistant} reached 20 wakes today (${day}); further wakes are skipped until local midnight`) return day;
  return [50, 100].some(limit => item.reason === `${item.assistant} reached ${limit} wakes today (${day}); automatic starts pause until local midnight; eligible work stays pending`) ? day : undefined;
}

export function dailyWakeBrake(item: LeadwrightItem): { resumesAt: string } | undefined {
  const day = dailyWakeDay(item);
  if (!day) return undefined;
  const midnight = new Date(`${day}T00:00:00`);
  if (!Number.isFinite(midnight.getTime())) return undefined;
  midnight.setDate(midnight.getDate() + 1);
  return { resumesAt: midnight.toISOString() };
}
