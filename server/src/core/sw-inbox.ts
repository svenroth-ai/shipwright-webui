/*
 * What a Shipwright 2.0 project waits for, as Inbox entries: every change with a
 * confirmation card or a stop question, and the findings that need a decision or
 * are due (all other findings appear only in Triage). A confirmation, a stop that
 * a decision answers and a stop that only needs resuming carry an `action`
 * (core/sw-decide.ts runs it).
 */
import { createHash } from "node:crypto";
import { readdirSync } from "node:fs";
import path from "node:path";

import { getConfig } from "../config.js";
import { swEndedRun, type SwEndedRun } from "./sw-ended-run.js";
import { swRunFolder } from "./sw-last-run.js";
import { swIsResuming, swLateChangeNote, swLateIds } from "./sw-late-failures.js";
import type { SwChangeDetail } from "./sw-change-reader.js";
import { isSwProject, readSwSnapshot, type SwProject } from "./sw-board.js";
import type { SwChange, SwSnapshot, SwStatusReader } from "./sw-status-reader.js";

/** What the operator may do with an entry: only what `sw` can record, with the values that were shown. */
export type SwInboxAction = (
  | { type: "confirm"; decisionId: string; digest: string; shown: string; fingerprint?: string }
  | { type: "answer"; decisionId: string; question: string }
  /** `run`: no stop is recorded, a run of this server ended here (core/sw-ended-run.ts); nothing to compare then. */
  | { type: "resume"; question: string; run?: string }
) & {
  /** The stop of the status this was drawn from (core/sw-stop-id.ts); absent without one. */
  stopId?: string;
};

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
  action?: SwInboxAction;
}

const text = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
const obj = (v: unknown): Record<string, unknown> | null =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
/** The confirmation a card offers, when it names its decision and shows its proposal. */
export function swConfirmAction(card: Record<string, unknown>): SwInboxAction | null {
  const decisionId = text(card.decision_id);
  const digest = text(card.delta_digest);
  if (text(card.unavailable) || !decisionId || !digest || !text(card.proposal)) return null;
  // The digest covers the commitments, not the whole text on screen: bind that too.
  const shown = createHash("sha256").update(JSON.stringify([card.question, card.answer, card.proposal])).digest("hex");
  // `sw` compares this with the text it shows at the time of the write; an export without it has no such check.
  const fingerprint = text(card.confirmation_fingerprint);
  return { type: "confirm", decisionId, digest, shown, ...(fingerprint ? { fingerprint } : {}) };
}

/** The decision a stop takes, complete enough for `sw decide`. */
export function swStopDecision(card: Record<string, unknown>) {
  const decision = card.answer_kind === "decision" && !text(card.unavailable) ? obj(card.decision) : null;
  const id = text(decision?.id);
  const question = text(decision?.question);
  const type = text(decision?.type);
  const affected = Array.isArray(decision?.affected) ? decision.affected.filter((a) => typeof a === "string") : [];
  return id && question && type && affected.length > 0 ? { id, question, type, affected } : null;
}

const blocks = (parts: Array<string | false | null>): string => parts.filter(Boolean).join("\n\n");

function entry(projectId: string, key: string, refId: string, title: string, body: string): SwInboxEntry {
  const id = `swq:${projectId}:${key}`;
  return { kind: "sw_question", taskId: id, sessionUuid: id, taskTitle: refId, projectId, refId, title, text: body };
}

/** A stop that only needs resuming: nothing is decided, `sw resume` continues the change. */
export function swStopResume(card: Record<string, unknown>): Extract<SwInboxAction, { type: "resume" }> | null {
  const question = text(card.question);
  return card.answer_kind === "resume" && !text(card.unavailable) && question ? { type: "resume", question } : null;
}

/** The action with the identifier of the change's stop, as the status it came from names it. */
function onStop(action: SwInboxAction, change: unknown): SwInboxAction {
  const stopId = text(obj(change)?.stop_id);
  return stopId ? { ...action, stopId } : action;
}

/** The row of a stopped change. `decision` answers it with a decision; every other kind says why it waits. */
function stopEntry(projectId: string, changeId: string, card: Record<string, unknown>): SwInboxEntry | null {
  if (swIsResuming(projectId, changeId)) return null;
  const question = text(card.question) ?? `${changeId}: stopped`;
  const decision = obj(card.decision);
  const answered = card.answer_kind === "decision" && decision !== null;
  const affected = Array.isArray(decision?.affected) ? decision.affected.filter((a) => typeof a === "string") : [];
  const body = blocks([
    `**Stopped:** ${question}`,
    answered && "It needs a decision to continue.",
    answered && affected.length > 0 && `Affected: ${affected.join(", ")}`,
    card.answer_kind === "resume" &&
      "No decision is needed. Resume clears the stop and starts a run.",
    text(card.unavailable) && `**Cannot be answered:** ${text(card.unavailable)}`,
    !answered && card.answer_kind !== "resume" && !text(card.unavailable) && "How to answer it is not reported.",
  ]);
  const stop = !answered ? "other" : decision.type === "product" ? "product" : "decision";
  const asks = swStopDecision(card);
  const action: SwInboxAction | null = asks ? { type: "answer", decisionId: asks.id, question: asks.question } : swStopResume(card);
  const row = entry(projectId, `stop:${changeId}`, changeId, question, body);
  return { ...row, stop, ...(action ? { action } : {}) };
}

/** The row of a change `sw` records no stop for, although the run that ended here left it waiting. */
function endedEntry(projectId: string, changeId: string, { said, run }: SwEndedRun, resumeFailed: boolean): SwInboxEntry {
  // A notice is shown as plain text.
  const body = blocks([resumeFailed ? said : `**Stopped:** ${said}`, "No decision is needed. Resume starts a run."]);
  const row = entry(projectId, `stop:${changeId}`, changeId, said, body);
  const action = { type: "resume" as const, question: said, run };
  return { ...row, stop: "other", action, ...(resumeFailed ? { notice: "error" as const } : {}) };
}

/**
 * What the Inbox adds to the entries the chat of a change shows too: it lists no resume while a run works,
 * and it does list a change whose run ended here without a recorded stop.
 */
export interface SwInboxOnly {
  ended(change: SwChange): SwEndedRun | null;
}

/** `late`: what failed after an early answer, per change; it goes into the change's entry, else into one of its own. */
export function swProjectQuestions(
  projectId: string,
  snapshot: SwSnapshot,
  late: (change: SwChange) => string | null = () => null,
  inbox?: SwInboxOnly,
): SwInboxEntry[] {
  const out: SwInboxEntry[] = [];
  if (snapshot.error) {
    const title = "Shipwright 2.0 status cannot be read";
    out.push({ ...entry(projectId, "status", "status", title, snapshot.error), notice: "error" });
  } else if (!snapshot.status) {
    const title = "Reading the Shipwright 2.0 status…";
    out.push({ ...entry(projectId, "status", "status", title, title), notice: "loading" });
  }
  for (const change of snapshot.status?.changes ?? []) {
    const first = out.length;
    const note = late(change);
    const addNote = () => {
      if (!note) return;
      const row = out[first];
      if (row) out[first] = { ...row, text: blocks([row.text, note]) };
      else out.push({ ...entry(projectId, `failed:${change.id}`, change.id, change.id, note), notice: "error" });
    };
    const asked = obj((change as { question?: unknown }).question);
    const stopped = asked && stopEntry(projectId, change.id, asked);
    // A run still at work clears or records the stop itself: there is nothing to resume yet.
    const working = inbox && stopped?.action?.type === "resume" && (change as { run_active?: unknown }).run_active === true;
    if (stopped && !working) out.push(stopped.action ? { ...stopped, action: onStop(stopped.action, change) } : stopped);
    const card = obj((change as { confirmation?: unknown }).confirmation);
    if (!card) {
      const ended = !stopped && !swIsResuming(projectId, change.id) ? inbox?.ended(change) : null;
      if (ended) out.push(endedEntry(projectId, change.id, ended, note !== null));
      // What a failed Resume kept is the core's words, which this row does not repeat beside its own "Resume".
      if (!ended) addNote();
      continue;
    }
    const question = text(card.question);
    const answer = text(card.answer);
    const body = blocks([
      question && `**Question:** ${question}`,
      answer && `**Proposed answer:** ${answer}`,
      text(card.unavailable) && `**Cannot be confirmed:** ${text(card.unavailable)}`,
      text(card.proposal),
    ]);
    const action = swConfirmAction(card);
    const row = entry(projectId, `change:${change.id}`, change.id, question ?? `${change.id}: confirmation needed`, body);
    out.push(action ? { ...row, action: onStop(action, change) } : row);
    addNote();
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

/** The changes of a project a run was started for here, so only those are looked into. */
function swIds(dataDir: string, projectId: string): Set<string> {
  try {
    return new Set(readdirSync(path.join(dataDir, "sw-runs", path.basename(projectId))));
  } catch {
    return new Set();
  }
}

interface Deps {
  getKnownProjectIds?: () => Iterable<string>;
  getProjectById?: (id: string) => object | undefined;
  dataDir?: string;
}

/** The questions of every 2.0 project; one unreadable project never fails the others. */
/** `open`: the Inbox page is showing, so the status is read as often as for the board. */
export function swInboxEntries(deps: Deps, reader: SwStatusReader, open = false): SwInboxEntry[] {
  const dataDir = deps.dataDir ?? getConfig().registryDir;
  return [...(deps.getKnownProjectIds?.() ?? [])].flatMap((id) => {
    const project = deps.getProjectById?.(id) as SwProject | undefined;
    if (!project || !isSwProject(project)) return [];
    try {
      const late = swLateIds(dataDir, "sw-runs", id);
      const ran = swIds(dataDir, id);
      return swProjectQuestions(
        id,
        readSwSnapshot(project, reader, undefined, open),
        (change) => (late.has(change.id) ? swLateChangeNote(swRunFolder(dataDir, id, change.id), change) : null),
        { ended: (change) => (ran.has(change.id) ? swEndedRun(swRunFolder(dataDir, id, change.id), change as unknown as SwChangeDetail) : null) },
      );
    } catch {
      return [];
    }
  });
}
