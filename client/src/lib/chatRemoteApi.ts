/*
 * chatRemoteApi.ts — fetch wrappers for Remote Control of a chat (FR-01.86, E-6, R-4):
 *   GET  /api/chat/:taskId/remote            { state, detail?, canSwitch, mayBeLive, on, pending, own }
 *   POST /api/chat/:taskId/remote { enabled }  the same shape
 *
 * (`canConnect`: the row may offer "Connect now".)
 * SoT: `server/src/chat/chat-remote.ts` (RemoteView). The two workspaces never import each other (DO-NOT #7), so the shape
 * is written out here. This file imports nothing from components/chat/ (fence): the info panel is shown where no chat socket is open.
 */

export type RemoteState = "off" | "waiting" | "connecting" | "connected" | "failed";

export interface RemoteView {
  state: RemoteState;
  /** The reason Claude Code gave, when the state is "failed". */
  detail?: string;
  canSwitch: boolean;
  /** "failed", yet the session may still be reachable (a refused switch-off, or a request that timed out). */
  mayBeLive: boolean;
  /** What the switch shows: waiting, connecting, connected, or failed while it may still be on (R-4). */
  on: boolean;
  /** A request is unconfirmed: the switch shows its target position and is busy. */
  pending: boolean;
  /** This chat's own switch was moved since the setting was last saved. */
  own: boolean;
  /** Remote Control is wanted, no process runs and an earlier conversation exists: the row may offer "Connect now" (unit 3a, R-1). */
  canConnect: boolean;
}

/** A non-2xx answer; `status` lets the caller tell "this task has no chat" (404, 409) from a passing error. */
export class ChatRemoteHttpError extends Error {
  constructor(readonly status: number, readonly code: string) {
    super(`chat remote: HTTP ${status} ${code}`);
    this.name = "ChatRemoteHttpError";
  }
}

const STATES: readonly string[] = ["off", "waiting", "connecting", "connected", "failed"];

function readView(body: unknown): RemoteView {
  const o = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
  const state = typeof o.state === "string" && STATES.includes(o.state) ? (o.state as RemoteState) : "off";
  const mayBeLive = o.mayBeLive === true;
  const on = typeof o.on === "boolean" ? o.on : state === "waiting" || state === "connecting" || state === "connected" || (state === "failed" && mayBeLive);
  return { state, ...(typeof o.detail === "string" ? { detail: o.detail } : {}), canSwitch: o.canSwitch !== false, mayBeLive, on, pending: o.pending === true, own: o.own === true, canConnect: o.canConnect === true };
}

async function call(taskId: string, init?: RequestInit): Promise<RemoteView> {
  const res = await fetch(`/api/chat/${encodeURIComponent(taskId)}/remote`, init);
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) throw new ChatRemoteHttpError(res.status, typeof (body as { error?: unknown } | null)?.error === "string" ? String((body as { error: string }).error) : "error");
  return readView(body);
}

export const fetchChatRemote = (taskId: string): Promise<RemoteView> => call(taskId);

/** `true` / `false` store the chat's own choice; `"connect"` ("Connect now") starts the connection of a wanted, resting chat and stores nothing. */
export const setChatRemote = (taskId: string, change: boolean | "connect"): Promise<RemoteView> =>
  call(taskId, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(change === "connect" ? { connect: true } : { enabled: change }) });
