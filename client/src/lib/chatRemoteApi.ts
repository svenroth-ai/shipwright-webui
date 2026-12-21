/*
 * chatRemoteApi.ts — fetch wrappers and the link rule for Remote Control of a chat (FR-01.86, E-6, R-6):
 *   GET  /api/chat/:taskId/remote            { state, url, detail?, canSwitch, mayBeLive }
 *   POST /api/chat/:taskId/remote { enabled }  the same shape
 *
 * SoT: `server/src/chat/chat-remote.ts` (RemoteView). The two workspaces never import each other (DO-NOT #7), so the shape
 * is written out here. This file imports nothing from components/chat/ (fence): the info panel is shown where no chat socket is open.
 */

export type RemoteState = "off" | "waiting" | "connecting" | "connected" | "failed";

export interface RemoteView {
  state: RemoteState;
  url: string | null;
  /** The reason Claude Code gave, when the state is "failed". */
  detail?: string;
  canSwitch: boolean;
  /** "failed", yet the session may still be reachable (a refused switch-off, or a request that timed out). */
  mayBeLive: boolean;
}

/** A non-2xx answer; `status` lets the caller tell "this task has no chat" (404, 409) from a passing error. */
export class ChatRemoteHttpError extends Error {
  constructor(readonly status: number, readonly code: string) {
    super(`chat remote: HTTP ${status} ${code}`);
    this.name = "ChatRemoteHttpError";
  }
}

const STATES: readonly string[] = ["off", "waiting", "connecting", "connected", "failed"];

/** The session address, or null: `https:`, the host exactly `claude.ai` (a port is refused), no user name or password (same rule as the server). */
export function safeRemoteUrl(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length > 2048) return null;
  try {
    const url = new URL(raw);
    return url.protocol === "https:" && url.host === "claude.ai" && url.username === "" && url.password === "" ? url.href : null;
  } catch {
    return null;
  }
}

function readView(body: unknown): RemoteView {
  const o = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
  const state = typeof o.state === "string" && STATES.includes(o.state) ? (o.state as RemoteState) : "off";
  return { state, url: safeRemoteUrl(o.url), ...(typeof o.detail === "string" ? { detail: o.detail } : {}), canSwitch: o.canSwitch !== false, mayBeLive: o.mayBeLive === true };
}

async function call(taskId: string, init?: RequestInit): Promise<RemoteView> {
  const res = await fetch(`/api/chat/${encodeURIComponent(taskId)}/remote`, init);
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) throw new ChatRemoteHttpError(res.status, typeof (body as { error?: unknown } | null)?.error === "string" ? String((body as { error: string }).error) : "error");
  return readView(body);
}

export const fetchChatRemote = (taskId: string): Promise<RemoteView> => call(taskId);

export const setChatRemote = (taskId: string, enabled: boolean): Promise<RemoteView> =>
  call(taskId, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled }) });
