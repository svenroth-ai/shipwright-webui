/*
 * codex-approvals.ts — what `codex app-server` asks of its client (FR-01.86). A command or a file change becomes the
 * permission card, a question the question card. Everything else is declined, never approved.
 */
import { REQ_PREFIX } from "../chat-requests.js";
import type { ChatSession } from "../chat-session.js";
import type { ChatQuestion } from "../chat-types.js";
import type { ApprovalReply } from "../chat-driver.js";
import { isObject, rpcError, rpcResult, text, type Json, type RpcId } from "./codex-rpc.js";

interface Open { rpcId: RpcId; ids?: Map<string, string> }

export class CodexRequests {
  /** Card id without its prefix -> the request it answers. */
  private readonly open = new Map<string, Open>();

  clear(): void { this.open.clear(); }

  /** Put the request on a card, or answer it with a refusal; `false`: it lacks what its kind needs (the contract is broken). */
  receive(s: ChatSession, rpcId: RpcId, method: string, p: Json, write: (line: string) => void): boolean {
    const itemId = text(p.itemId) ?? "";
    const key = `codex-${itemId}-${String(rpcId)}`;
    const id = `${REQ_PREFIX}${key}`;
    switch (method) {
      case "item/commandExecution/requestApproval": {
        if (itemId === "") return false;
        const net = isObject(p.networkApprovalContext) ? p.networkApprovalContext : null;
        const command = text(p.command) ?? (net ? `network access: ${text(net.protocol) ?? ""} ${text(net.host) ?? ""}` : "");
        this.open.set(key, { rpcId });
        const reason = text(p.reason);
        s.add({ kind: "permission", id, toolName: "Bash", input: { command, ...(text(p.cwd) ? { cwd: p.cwd } : {}) }, state: "pending", suggestions: [{ type: "codex_session" }], ...(reason ? { description: reason } : {}) });
        return true;
      }
      case "item/fileChange/requestApproval": {
        if (itemId === "") return false;
        const paths = s.items.filter((i) => i.kind === "tool" && (i.id === itemId || i.id.startsWith(`${itemId}:`))).map((i) => (i.kind === "tool" ? String(i.input.file_path ?? "") : ""));
        this.open.set(key, { rpcId });
        const reason = text(p.reason);
        s.add({ kind: "permission", id, toolName: "Edit", input: { file_path: paths.join(", ") || (text(p.grantRoot) ?? "") }, state: "pending", suggestions: [{ type: "codex_session" }], ...(reason ? { description: reason } : {}) });
        return true;
      }
      case "item/tool/requestUserInput": {
        const asked = Array.isArray(p.questions) ? p.questions.filter(isObject) : [];
        if (asked.length === 0) return false;
        if (asked.some((q) => q.isSecret === true)) {
          write(rpcResult(rpcId, { answers: {} })); // a secret never goes through the chat
          s.addNotice("Codex asked for a secret. The chat does not collect secrets, so the question was declined.", "warn");
          return true;
        }
        const ids = new Map<string, string>();
        const questions: ChatQuestion[] = asked.map((q) => {
          const question = text(q.question) ?? "";
          ids.set(question, text(q.id) ?? "");
          const options = (Array.isArray(q.options) ? q.options : []).filter(isObject).map((o) => ({ label: text(o.label) ?? "", ...(text(o.description) ? { description: o.description as string } : {}) }));
          return { question, options, ...(text(q.header) ? { header: q.header as string } : {}) };
        });
        this.open.set(key, { rpcId, ids });
        s.add({ kind: "question", id, questions, state: "pending" });
        return true;
      }
      default:
        write(declined(rpcId, method));
        s.addNotice(`Codex asked for something the chat does not offer (${method.slice(0, 80)}); it was declined.`, "warn");
        return true;
    }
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

  private take(key: string): Open {
    const asked = this.open.get(key);
    this.open.delete(key);
    // The card is older than the process: an id no request has, which Codex ignores.
    return asked ?? { rpcId: `gone-${key}` };
  }
}

/** The refusal in the shape the method answers with; a method nobody knows gets an error. */
export function declined(rpcId: RpcId, method: string): string {
  switch (method) {
    case "item/permissions/requestApproval": return rpcResult(rpcId, { permissions: {}, scope: "turn" }); // grants nothing
    case "applyPatchApproval":
    case "execCommandApproval": return rpcResult(rpcId, { decision: { denied: { rejection: "declined by the chat" } } });
    case "mcpServer/elicitation/request": return rpcResult(rpcId, { action: "decline", content: null, _meta: null });
    default: return rpcError(rpcId, "declined by the chat");
  }
}
