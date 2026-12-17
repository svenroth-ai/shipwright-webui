/*
 * pty-host/host-adopt.ts — take over the detached sessions a previous server left in the host.
 */
import type { HostLink } from "./host-client.js";
import type { SessionInfo } from "./protocol.js";
import type { PtyHandleApi } from "../terminal/pty-manager.js";

/**
 * Take over every detached, keyed session. A refused one (it exited meanwhile, or another server took it)
 * only skips that session; a silent host or dead link ends the whole attempt so boot is not delayed N x 5 s.
 * Sessions still owned are asked for once more after a second (a quick restart can list while the old
 * server's socket is still closing).
 */
export async function adoptAll(
  link: Pick<HostLink, "listSessions" | "adopt">,
  retryDelayMs = 1000,
  log: (m: string) => void = () => {},
): Promise<Array<{ info: SessionInfo; pty: PtyHandleApi }>> {
  const out: Array<{ info: SessionInfo; pty: PtyHandleApi }> = [];
  for (let round = 0; round < 2; round++) {
    let stillOwned = false;
    const sessions = await link.listSessions();
    for (const info of sessions) {
      // Not a task's pty / already ours / an assistant's own claude (its exit bookkeeping is bound at spawn time; left to its TTL).
      if (info.key === "" || info.kind === "claude" || out.some((o) => o.info.id === info.id)) continue;
      if (info.owned === true) { stillOwned = true; continue; }
      const got = await link.adopt(info, info.cols, info.rows);
      if (got === "timeout") {
        const rest = sessions.filter((x) => x.key !== "" && x.id !== info.id && !out.some((o) => o.info.id === x.id)).map((x) => x.key);
        log(`[pty-host] the host stopped answering during re-adoption; not adopted: ${[info.key, ...rest].join(", ")}`);
        return out;
      }
      if (got !== "refused") out.push({ info, pty: got });
    }
    if (!stillOwned) break;
    await new Promise((r) => setTimeout(r, retryDelayMs));
  }
  return out;
}
