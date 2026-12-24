/*
 * chat-budget.ts — the retained size of a conversation (FR-01.86, E-13).
 *
 * The whole conversation a session keeps counts toward the budget: user text,
 * assistant text, thinking, tool inputs and results, pending payloads. Over the
 * cap, the oldest bodies become stubs in this order: tool results, then
 * finished text items, then finished tool inputs. A pending permission,
 * question or plan, a notice, an item still streaming and a message of the user that still waits (or is kept
 * as "Not sent") are never evicted.
 */
import { CHAT_LIMITS } from "./chat-limits.js";
import { CHAT_STUB_RESULT, type ChatItem } from "./chat-types.js";

export const STUB_RESULT = CHAT_STUB_RESULT;
export const STUB_TEXT = "[earlier text dropped: the session reached its size limit]";

const bytes = (s: string): number => Buffer.byteLength(s, "utf8");
const json = (v: unknown): number => (v === undefined ? 0 : bytes(JSON.stringify(v)));

export function measure(i: ChatItem): number {
  switch (i.kind) {
    case "user":
    case "assistant_text":
    case "thinking":
      return bytes(i.text);
    case "notice":
      return bytes(i.text) + bytes(i.href ?? "");
    case "tool":
      return json(i.input) + bytes(i.result ?? "") + bytes(i.task?.summary ?? "") // what an agent returned counts like a tool result (R-12)
        + json(i.sent) + bytes(i.caption ?? "") + json(i.resultPictures);
    case "permission":
      return json(i.input) + json(i.suggestions);
    case "question":
      return json(i.questions) + json(i.answers);
    case "plan":
      return bytes(i.plan) + json(i.input);
  }
}

function stubRequest(i: ChatItem): Partial<ChatItem> | null {
  if (i.kind === "permission") return { input: {}, suggestions: [], truncated: true };
  if (i.kind === "plan") return { plan: "", input: {}, truncated: true };
  if (i.kind === "question") return { questions: [], truncated: true };
  return null;
}

export class SessionBudget {
  private readonly sizes = new Map<string, number>();
  private sum = 0;

  get total(): number { return this.sum; }

  /** Re-measure one item after it was added or changed. */
  track(item: ChatItem): void {
    const next = measure(item);
    this.sum += next - (this.sizes.get(item.id) ?? 0);
    this.sizes.set(item.id, next);
  }

  /** The item left the conversation. */
  drop(id: string): void {
    this.sum -= this.sizes.get(id) ?? 0;
    this.sizes.delete(id);
  }

  /** Streaming path: the item grew by this text. */
  grow(id: string, text: string): void {
    const n = bytes(text);
    this.sizes.set(id, (this.sizes.get(id) ?? 0) + n);
    this.sum += n;
  }

  /** Stub items, oldest first, until the budget holds; returns the patches to announce. */
  evict(items: readonly ChatItem[], cap = CHAT_LIMITS.sessionBudgetBytes): { id: string; patch: Partial<ChatItem> }[] {
    const out: { id: string; patch: Partial<ChatItem> }[] = [];
    const stub = (i: ChatItem, patch: Partial<ChatItem>): void => { out.push({ id: i.id, patch }); };
    const apply = (): void => { for (const o of out) { const it = items.find((x) => x.id === o.id); if (it) { Object.assign(it, o.patch); this.track(it); } } out.length = 0; };
    const announced: { id: string; patch: Partial<ChatItem> }[] = [];
    const passes: ((i: ChatItem) => Partial<ChatItem> | null)[] = [
      (i) => (i.kind === "tool" && i.result !== undefined && i.result !== STUB_RESULT ? { result: STUB_RESULT, truncated: true } : null),
      (i) => (i.kind === "tool" && i.task?.summary !== undefined && i.task.summary !== STUB_RESULT ? { task: { ...i.task, summary: STUB_RESULT }, truncated: true } : null),
      // A request that has been answered no longer needs its payload (the decision stays visible).
      (i) => ((i.kind === "permission" || i.kind === "plan" || i.kind === "question") && i.state !== "pending" && i.truncated !== true ? stubRequest(i) : null),
      (i) => (((i.kind === "user" && !i.queued && i.takenBack !== "kept") || ((i.kind === "assistant_text" || i.kind === "thinking") && i.done)) && i.text !== STUB_TEXT ? { text: STUB_TEXT, truncated: true } : null),
      (i) => (i.kind === "tool" && i.status !== "running" && Object.keys(i.input).length > 0 ? { input: {}, inputDropped: true } : null),
    ];
    for (const pass of passes) {
      for (const i of items) {
        if (this.sum <= cap) return announced;
        const patch = pass(i);
        if (!patch) continue;
        stub(i, patch);
        announced.push({ id: i.id, patch });
        apply();
      }
    }
    return announced;
  }
}
