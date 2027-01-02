export type PreparePhase = "validating" | "testing" | "auditing" | "verifying" | "reused";

/** Project only the fixed phase enum from the authenticated creator subprocess. */
export function creatorPreparePhase(line: string): PreparePhase | undefined {
  const prefix = "LW_CREATOR ";
  if (!line.startsWith(prefix) || line.length > 256) return;
  try {
    const event = JSON.parse(line.slice(prefix.length));
    if (event?.type !== "system" || event.subtype !== "status") return;
    const phase = event.status;
    if (phase === "validating" || phase === "testing" || phase === "auditing" || phase === "verifying" || phase === "reused") return phase;
  } catch { /* Ignore non-protocol diagnostics. */ }
}
