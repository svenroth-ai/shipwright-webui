/** Convert a wall-clock minute in the operator's time zone. A gap returns
 * no candidates. A repeated minute returns each distinct instant. */
export function observationStartInstants(value: string, timeZone: string): string[] {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return [];
  const wall = Date.parse(value + ":00Z");
  if (!Number.isFinite(wall) || new Date(wall).toISOString().slice(0, 16) !== value) return [];
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone, calendar: "iso8601", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  });
  const localTime = (at: number) => {
    const parts = Object.fromEntries(formatter.formatToParts(at).map(({ type, value }) => [type, value]));
    return `${parts.year!.padStart(4, "0")}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
  };
  const day = 24 * 60 * 60 * 1000;
  const offsets = new Set([wall - day, wall, wall + day].map((at) => at - Date.parse(localTime(at) + ":00Z")));
  const matches = [];
  for (const offset of offsets) {
    const at = wall + offset;
    if (localTime(at) === value) matches.push(new Date(at).toISOString());
  }
  return matches.sort();
}
