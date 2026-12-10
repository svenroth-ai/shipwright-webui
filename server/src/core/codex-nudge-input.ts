import type { PtyManager } from "../terminal/pty-manager.js";

/** Match the bottom input rows, not the older Codex banner in shell scrollback. */
export function hasEmptyCodexPrompt(screen: string): boolean {
  const tail = screen.trimEnd().split("\n").slice(-4).map((row) => row.trim());
  const footer = tail.at(-1) ?? "";
  if (!footer.includes("? for shortcuts") && !/\bcontext left\b/.test(footer)) return false;
  return tail.slice(0, -1).some((row, i) => /^›(?: Ask Codex to do anything)?$/.test(row) &&
    tail.slice(i + 1, -1).every((following) => !following || /^\S.* · \S/.test(following)));
}

export function submitCodexNudge(pty: Pick<PtyManager, "write" | "writeIdle">, taskId: string, bytes: string): Promise<boolean> {
  if (!pty.writeIdle(taskId)) return Promise.resolve(false);
  return new Promise((resolve) => {
    pty.write(taskId, bytes, "server", (err) => resolve(!err));
  });
}
