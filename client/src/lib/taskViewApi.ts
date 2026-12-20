/*
 * taskViewApi - the client call of POST /api/external/tasks/:id/view (FR-01.86, unit 4).
 * In its own file because externalApi.ts is at its size ceiling. Never throws on an HTTP refusal: the
 * answer carries the server's code (and the stored task when the server sent one), so the caller can
 * reconcile with what is stored.
 */
import { EXTERNAL_API, type ExternalTask } from "./externalApi";

export type TaskViewTarget = "chat" | "terminal";

export type SwitchViewResult =
  | { ok: true; task: ExternalTask }
  | { ok: false; code: string; running?: "answer" | "terminal"; task?: ExternalTask };

export async function postTaskView(taskId: string, view: TaskViewTarget, confirm = false): Promise<SwitchViewResult> {
  const r = await fetch(`${EXTERNAL_API}/tasks/${encodeURIComponent(taskId)}/view`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(confirm ? { view, confirm: true } : { view }),
  });
  const body = (await r.json().catch(() => ({}))) as { task?: ExternalTask; error?: unknown; running?: unknown };
  if (r.ok && body.task) return { ok: true, task: body.task };
  const running = body.running === "answer" || body.running === "terminal" ? body.running : undefined;
  return { ok: false, code: typeof body.error === "string" ? body.error : `http_${r.status}`, ...(running ? { running } : {}), ...(body.task ? { task: body.task } : {}) };
}
