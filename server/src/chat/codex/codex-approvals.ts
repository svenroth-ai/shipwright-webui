/*
 * codex-approvals.ts — what `codex app-server` asks of its client (FR-01.86). A command or a file change becomes the
 * permission card, a question the question card. Everything else is declined, never approved. What it sends is
 * untrusted: a card never shows less than "Allow" grants, and an id is never used twice.
 */
import path from "node:path";

import { REQ_PREFIX } from "../chat-requests.js";
import type { ChatSession } from "../chat-session.js";
import type { ChatQuestion } from "../chat-types.js";
import type { ApprovalReply } from "../chat-driver.js";
import { cardChanges, changeCard, writtenBy, changeKey, type FileChange } from "./codex-changes.js";
import { isObject, rpcError, rpcResult, text, type Json, type RpcId } from "./codex-rpc.js";
import { visible, visibleCommand } from "./codex-visible.js";

interface Open { rpcId: RpcId; method: string; itemId: string; ids?: Map<string, string> }

/** The request fields the card stands for; any other field with a value could grant what nobody saw. */
const KNOWN = new Map<string, string[]>(Object.entries({
  "item/commandExecution/requestApproval": ["kind", "threadId", "turnId", "itemId", "startedAtMs", "approvalId", "environmentId", "reason", "networkApprovalContext", "command", "cwd", "commandActions", "proposedExecpolicyAmendment", "proposedNetworkPolicyAmendments", "availableDecisions"], // the proposals are granted only by decisions the chat never sends
  "item/fileChange/requestApproval": ["threadId", "turnId", "itemId", "startedAtMs", "reason", "grantRoot"],
}));

/** A value the card shows as text: absent, or a non-empty string. */
const optional = (x: unknown): string | null | false => (x === undefined || x === null ? null : typeof x === "string" && x !== "" ? x : false);

export type Refused = { refused: string };

export class CodexRequests {
  /** Card id without its prefix -> the request it answers. */
  private readonly open = new Map<string, Open>();
  /** Every request id of this process, typed: 5 is not "5". */
  private readonly seen = new Set<string>();
  /** The changes of each file item, as last told. */
  private readonly changes = new Map<string, FileChange[] | null>();

  /** The task's folder: a path outside it is marked on the card. */
  folder = "";

  /** Which process this is: the next one starts its ids again, and its cards must not take an old card's id. */
  private process = 0;

  clear(): void {
    this.process++;
    this.open.clear();
    this.seen.clear();
    this.changes.clear();
  }

  /** The item's changes; `false`: they differ from what a card on screen shows (the contract is broken). */
  noteChanges(itemId: string, list: unknown): boolean {
    const next = cardChanges(list);
    const shown = [...this.open.values()].some((o) => o.itemId === itemId && o.method === "item/fileChange/requestApproval");
    if (shown && changeKey(next) !== changeKey(this.changes.get(itemId) ?? null)) return false;
    this.changes.set(itemId, next);
    return true;
  }

  /** Take the id for this request; `false`: it was used before. Asked first, whatever becomes of the request. */
  claim(rpcId: RpcId): boolean {
    const typed = JSON.stringify(rpcId);
    if (this.seen.has(typed)) return false;
    this.seen.add(typed);
    return true;
  }

  /** The turn is over: nothing of it waits for an answer. */
  endTurn(): void { this.open.clear(); }

  /** Put the request on a card, or answer it with a refusal. A returned text says how the contract was broken. */
  receive(s: ChatSession, rpcId: RpcId, method: string, p: Json, write: (line: string) => void, notice: (text: string) => void): string | null {
    const itemId = text(p.itemId) ?? "";
    const known = KNOWN.get(method);
    if (method !== "item/tool/requestUserInput" && !known) {
      write(declined(rpcId, method));
      notice(`Codex asked for something the chat does not offer (${method.slice(0, 80)}); it was declined.`);
      return null;
    }
    if (itemId === "") return method;
    const refuse = (why: string): null => {
      write(declined(rpcId, method));
      notice(`Codex asked for an approval the chat cannot show in full (${why.slice(0, 120)}), so it was declined.`);
      return null;
    };
    const key = `codex-${this.process}-${JSON.stringify([itemId, rpcId])}`;
    const id = `${REQ_PREFIX}${key}`;
    if (method === "item/tool/requestUserInput") return this.question(s, { rpcId, method, itemId }, key, p, write, notice);

    const unknown = Object.keys(p).find((k) => !known!.includes(k) && p[k] !== null);
    if (unknown) return refuse(`unknown field ${unknown}`);
    const reason = optional(p.reason);
    if (reason === false) return refuse("reason");
    const asked = method === "item/commandExecution/requestApproval" ? commandCard(p, this.mark) : this.fileCard(itemId, p);
    if ("refused" in asked) return refuse(asked.refused);
    const { scope, ...card } = asked;
    this.open.set(key, { rpcId, method, itemId });
    s.add({ kind: "permission", id, client: "codex", ...card, state: "pending", suggestions: [{ type: "codex_session", scope }], ...(reason ? { description: visible(reason) } : {}) });
    return null;
  }

  /** A path as the card writes it; one outside the task's folder says so. */
  private readonly mark = (target: string): string => {
    const rel = this.folder ? path.relative(this.folder, path.resolve(this.folder, target)) : "";
    const outside = rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel);
    return outside ? `${visible(target)} (outside the project)` : visible(target);
  };

  private fileCard(itemId: string, p: Json): Card | Refused {
    const changes = this.changes.get(itemId);
    if (!changes) return { refused: "the files it changes are not fully known" };
    const root = optional(p.grantRoot);
    if (root === false) return { refused: "grantRoot" };
    if (changes.some((c) => c.diff === undefined)) return { refused: "the content of a change is not given" };
    const { toolName, lines } = changeCard(changes, this.mark);
    const written = writtenBy(changes, this.mark);
    // Above the preview: said where it is read without scrolling.
    const above = [written.cut ? "Not all of it is shown: the content is cut off." : null, root ? `Also allows writing anywhere under: ${this.mark(root)}` : null].filter(Boolean).join("\n");
    return { toolName, scope: root ? "folder" : "files", input: { file_path: lines, ...(above ? { description: above } : {}), content: written.text } };
  }

  private question(s: ChatSession, open: Open, key: string, p: Json, write: (line: string) => void, notice: (text: string) => void): string | null {
    const asked = Array.isArray(p.questions) ? p.questions.filter(isObject) : [];
    if (asked.length === 0) return open.method;
    if (asked.some((q) => q.isSecret === true)) {
      write(rpcResult(open.rpcId, { answers: {} })); // a secret never goes through the chat
      notice("Codex asked for a secret. The chat does not collect secrets, so the question was declined.");
      return null;
    }
    const ids = new Map<string, string>();
    const questions: ChatQuestion[] = asked.map((q) => {
      const question = text(q.question) ?? "";
      ids.set(question, text(q.id) ?? "");
      const options = (Array.isArray(q.options) ? q.options : []).filter(isObject).map((o) => ({ label: text(o.label) ?? "", ...(text(o.description) ? { description: o.description as string } : {}) }));
      return { question, options, ...(text(q.header) ? { header: q.header as string } : {}) };
    });
    this.open.set(key, { ...open, ids });
    s.add({ kind: "question", id: `${REQ_PREFIX}${key}`, client: "codex", questions, state: "pending" });
    return null;
  }

  approve(key: string, reply: ApprovalReply): string {
    const asked = this.take(key);
    const decision = !reply.allow ? "decline" : reply.remember ? "acceptForSession" : "accept";
    return rpcResult(asked.rpcId, { decision });
  }

  answer(key: string, answers: Record<string, string>): string {
    const asked = this.take(key);
    const out: Json = {};
    for (const [question, a] of Object.entries(answers)) {
      const qid = asked.ids?.get(question);
      if (qid) out[qid] = { answers: [a] };
    }
    return rpcResult(asked.rpcId, { answers: out });
  }

  /** Answer every request still open with a no: its card is gone. */
  declineOpen(write: (line: string) => void): void {
    for (const o of this.open.values()) write(declined(o.rpcId, o.method));
    this.open.clear();
  }

  private take(key: string): Open {
    const asked = this.open.get(key);
    this.open.delete(key);
    // The card is older than the process: an id no request has, which Codex ignores.
    return asked ?? { rpcId: `gone-${key}`, method: "", itemId: "" };
  }
}

/** What "for this session" grants, by the kind of the request: Codex's own scope, not ours. */
type Card = { toolName: string; scope: "command" | "host" | "files" | "folder"; input: Json };

/** The card of a command: the command and, below it, everything else "Allow" covers. */
function commandCard(p: Json, mark: (target: string) => string): Card | Refused {
  if (p.kind !== undefined && p.kind !== "command" && p.kind !== "humanCommand") return { refused: typeof p.kind === "string" ? `kind ${p.kind}` : "kind" };
  const command = optional(p.command);
  if (command === false) return { refused: "command" };
  const cwd = optional(p.cwd);
  if (cwd === false) return { refused: "cwd" };
  const environment = optional(p.environmentId);
  if (environment === false) return { refused: "environmentId" };
  let network: string | null = null;
  if (p.networkApprovalContext !== undefined && p.networkApprovalContext !== null) {
    const net = isObject(p.networkApprovalContext) ? p.networkApprovalContext : {};
    if (Object.keys(net).some((k) => k !== "host" && k !== "protocol")) return { refused: "networkApprovalContext" };
    const host = text(net.host);
    const protocol = text(net.protocol);
    if (!host || !protocol) return { refused: "networkApprovalContext" };
    network = `Allows network access to: ${visible(protocol)} ${visible(host)}`;
  }
  if (!command && !network) return { refused: "no command" };
  // No context, but Codex proposes to let these hosts through from now on: the command goes to them.
  const hosts = [...new Set((Array.isArray(p.proposedNetworkPolicyAmendments) ? p.proposedNetworkPolicyAmendments : [])
    .flatMap((a) => (isObject(a) && a.action === "allow" && typeof a.host === "string" && a.host !== "" ? [visible(a.host)] : [])))];
  const goes = !network && hosts.length > 0 ? `Goes to the network: ${hosts.join(", ")}` : null;
  const also = [command ? network : null, goes, cwd ? `In: ${mark(cwd)}` : null, environment ? `Environment: ${visible(environment)}` : null].filter(Boolean).join("\n");
  return { toolName: "Bash", scope: network ? "host" : "command", input: { command: command ? visibleCommand(command) : network!, ...(also ? { description: also } : {}) } };
}

/** The refusal in the shape the method answers with; a method nobody knows gets an error. */
export function declined(rpcId: RpcId, method: string): string {
  switch (method) {
    case "item/commandExecution/requestApproval":
    case "item/fileChange/requestApproval": return rpcResult(rpcId, { decision: "decline" });
    case "item/tool/requestUserInput": return rpcResult(rpcId, { answers: {} });
    case "item/permissions/requestApproval": return rpcResult(rpcId, { permissions: {}, scope: "turn" }); // grants nothing
    case "applyPatchApproval":
    case "execCommandApproval": return rpcResult(rpcId, { decision: { denied: { rejection: "declined by the chat" } } });
    case "mcpServer/elicitation/request": return rpcResult(rpcId, { action: "decline", content: null, _meta: null });
    default: return rpcError(rpcId, "declined by the chat");
  }
}
