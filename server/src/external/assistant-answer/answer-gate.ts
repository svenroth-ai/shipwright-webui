/*
 * answer-gate.ts - who may answer: the watch, the assistant's stage and the task, from leadwright.json and the task
 * row (split out of answer-route.ts). Synchronous (readState is cached), so the route runs it again right before the write.
 */
import type { ExternalTask } from "../../core/sdk-sessions-store.js";
import { itemRefusal } from "./answer-item-check.js";
import type { AnswerRouteDeps } from "./answer-route.js";
import type { AnswerRequest, Gate } from "./answer-types.js";

export function answerGate(deps: Pick<AnswerRouteDeps, "readState" | "leadsRoot">, task: ExternalTask, req: AnswerRequest): Gate {
  const state = deps.readState(deps.leadsRoot);
  if (!state.ok) return state.reason === "absent" ? { ok: false, body: { error: "leadwright_not_set_up" }, status: 404 } : { ok: false, body: { error: "leadwright_state_unusable", reason: state.reason }, status: 503 };
  if (state.state.watchedByInvalid !== undefined) return { ok: false, body: { error: "leadwright_state_unusable", reason: "watched_by_invalid" }, status: 503 };
  const watch = state.state.watchedBy && Object.hasOwn(state.state.watchedBy, task.taskId) ? state.state.watchedBy[task.taskId] : undefined;
  if (watch === undefined || watch.assistant !== req.assistant) return { ok: false, reason: "not_watched" };
  const record = state.state.assistants && Object.hasOwn(state.state.assistants, req.assistant) ? state.state.assistants[req.assistant] : undefined;
  if (record === undefined || record.status !== "active") return { ok: false, reason: "assistant_not_active" };
  // A proposing watcher sends only what the operator approved (WU 5): its request names the item. Any request that
  // names one is checked against it, in stage acts too.
  if (record.stage === "proposes" && req.itemId === undefined) return { ok: false, reason: "item_required" };
  if (record.stage !== "acts" && record.stage !== "proposes") return { ok: false, reason: "assistant_not_acting" };
  if (task.state === "done") return { ok: false, reason: "task_done" };
  if (req.itemId !== undefined) {
    if (state.state.itemsInvalid !== undefined) return { ok: false, body: { error: "leadwright_state_unusable", reason: "items_invalid" }, status: 503 };
    const item = state.state.items && Object.hasOwn(state.state.items, req.itemId) ? state.state.items[req.itemId] : undefined;
    const refusal = itemRefusal(item, { assistant: req.assistant, taskId: task.taskId, turnRef: req.turnRef, answer: req.answer });
    if (refusal !== null) return { ok: false, reason: refusal };
  }
  return { ok: true, name: typeof record.name === "string" && record.name.trim() !== "" ? record.name : req.assistant };
}
