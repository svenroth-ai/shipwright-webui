/**
 * The warning shown when the terminal prewarm (`POST /api/terminal/:id/spawn`) is refused.
 * A task whose earlier terminal may still run in the terminal host answers 409 `terminal_still_running`
 * with a plain sentence; that sentence is shown as is instead of the raw JSON.
 */
export function describePrewarmFailure(status: number, body: string): string {
  try {
    const j = JSON.parse(body) as { error?: unknown; detail?: unknown };
    if (j.error === "terminal_still_running" && typeof j.detail === "string") return j.detail;
  } catch {
    /* not JSON: fall through to the generic form */
  }
  return `prewarm ${status}${body ? `: ${body.slice(0, 120)}` : ""}`;
}
