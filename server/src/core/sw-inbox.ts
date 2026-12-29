/*
 * What a Shipwright 2.0 project waits for, as Inbox entries: every change with a
 * confirmation card or a stop question, and the findings that need a decision or
 * are due. Read only; all other findings appear only in Triage.
 */
import { isSwProject, readSwSnapshot, type SwProject } from "./sw-board.js";
import type { SwSnapshot, SwStatusReader } from "./sw-status-reader.js";

export interface SwInboxEntry {
  kind: "sw_question";
  /** Unique per question; no task or session stands behind it. */
  taskId: string;
  sessionUuid: string;
  taskTitle: string;
  projectId: string;
  /** The change or finding id. */
  refId: string;
  title: string;
  text: string;
  /** A notice about the status read, not a question: it failed, or has not finished. */
  notice?: "error" | "loading";
  /** A stopped change: whether a decision answers it, and of which type; absent for other entries. */
  stop?: "product" | "decision" | "other";
}

const text = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
const obj = (v: unknown): Record<string, unknown> | null =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
const blocks = (parts: Array<string | false | null>): string => parts.filter(Boolean).join("\n\n");

function entry(projectId: string, key: string, refId: string, title: string, body: string): SwInboxEntry {
  const id = `swq:${projectId}:${key}`;
  return { kind: "sw_question", taskId: id, sessionUuid: id, taskTitle: refId, projectId, refId, title, text: body };
}

/** The row of a stopped change. `decision` answers it with a decision; every other kind says why it waits. */
function stopEntry(projectId: string, changeId: string, card: Record<string, unknown>): SwInboxEntry | null {
  const question = text(card.question) ?? `${changeId}: stopped`;
  const decision = obj(card.decision);
  const answered = card.answer_kind === "decision" && decision !== null;
  const affected = Array.isArray(decision?.affected) ? decision.affected.filter((a) => typeof a === "string") : [];
  const body = blocks([
    `**Stopped:** ${question}`,
    answered && "It needs a decision to continue.",
    answered && affected.length > 0 && `Affected: ${affected.join(", ")}`,
    card.answer_kind === "resume" && "A step failed repeatedly. No decision is needed; resume the change to continue.",
    text(card.unavailable) && `**Cannot be answered:** ${text(card.unavailable)}`,
    !answered && card.answer_kind !== "resume" && !text(card.unavailable) && "How to answer it is not reported.",
  ]);
  const stop = !answered ? "other" : decision.type === "product" ? "product" : "decision";
  return { ...entry(projectId, `stop:${changeId}`, changeId, question, body), stop };
}

export function swProjectQuestions(projectId: string, snapshot: SwSnapshot): SwInboxEntry[] {
  const out: SwInboxEntry[] = [];
  if (snapshot.error) {
    const title = "Shipwright 2.0 status cannot be read";
    out.push({ ...entry(projectId, "status", "status", title, snapshot.error), notice: "error" });
  } else if (!snapshot.status) {
    const title = "Reading the Shipwright 2.0 status…";
    out.push({ ...entry(projectId, "status", "status", title, title), notice: "loading" });
  }
  for (const change of snapshot.status?.changes ?? []) {
    const asked = obj((change as { question?: unknown }).question);
    const stopped = asked && stopEntry(projectId, change.id, asked);
    if (stopped) out.push(stopped);
    const card = obj((change as { confirmation?: unknown }).confirmation);
    if (!card) continue;
    const question = text(card.question);
    const answer = text(card.answer);
    const body = blocks([
      question && `**Question:** ${question}`,
      answer && `**Proposed answer:** ${answer}`,
      text(card.unavailable) && `**Cannot be confirmed:** ${text(card.unavailable)}`,
      text(card.proposal),
    ]);
    out.push(entry(projectId, `change:${change.id}`, change.id, question ?? `${change.id}: confirmation needed`, body));
  }
  const findings = snapshot.status?.open_findings;
  for (const value of Array.isArray(findings) ? findings : []) {
    const f = obj(value);
    const id = text(f?.id);
    const title = text(f?.title);
    if (!f || !id || !title || text(f.file) || (f.needs_decision !== true && f.due !== true)) continue;
    const body = blocks([
      title,
      f.needs_decision === true && "Needs a decision.",
      f.due === true && `Due${text(f.return_date) ? ` since ${text(f.return_date)}` : ""}.`,
      text(f.location) && `Location: ${text(f.location)}`,
      text(f.rule) && `Rule: ${text(f.rule)}`,
    ]);
    out.push(entry(projectId, `finding:${id}`, id, title, body));
  }
  return out;
}

interface Deps {
  getKnownProjectIds?: () => Iterable<string>;
  getProjectById?: (id: string) => object | undefined;
}

/** The questions of every 2.0 project; one unreadable project never fails the others. */
export function swInboxEntries(deps: Deps, reader: SwStatusReader): SwInboxEntry[] {
  return [...(deps.getKnownProjectIds?.() ?? [])].flatMap((id) => {
    const project = deps.getProjectById?.(id) as SwProject | undefined;
    if (!project || !isSwProject(project)) return [];
    try {
      return swProjectQuestions(id, readSwSnapshot(project, reader));
    } catch {
      return [];
    }
  });
}
