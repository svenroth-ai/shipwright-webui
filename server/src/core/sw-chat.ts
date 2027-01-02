/*
 * sw-chat.ts — what the chat frame of a Shipwright 2.0 change shows: one line per
 * step of the runs this server started (their output.log), and the change's open
 * question, confirmation and stop as the Inbox lists them. No session stands
 * behind it and nothing is run for it.
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";

import { swApprovalWait } from "./sw-approval.js";
import { swStepName, swTurnItems, type SwChatItem } from "./sw-chat-turns.js";
import type { SwChangeDetail, SwChangeSnapshot } from "./sw-change-reader.js";
import { swProjectQuestions, type SwInboxEntry } from "./sw-inbox.js";
import type { SwTurns } from "./sw-turns.js";
import { swWaitingMessages, type SwWaitingMessage } from "./sw-waiting.js";
import { swLateChangeNote } from "./sw-late-failures.js";
import { swReportedLine, swRunTail, swStandingRunFailure, swUnrunStep } from "./sw-last-run.js";
import { swCouldNotRun, swStepSaid } from "./sw-mission-steps.js";
import { isDigest } from "./sw-review-rows.js";
import { SW_RESTART_EXIT, SW_RUN_EMPTIED, SW_RUN_EXIT } from "./sw-runner.js";
import type { SwStatus } from "./sw-status-reader.js";

export const SW_NO_STEPS = "No steps reported";
/** The words of the Mission feed, whose place the frame takes. */
export const SW_EARLIER = "Earlier activity is not shown.";
export const SW_UNREAD_RECORDS = "Some records of this change could not be read.";
const MAX_RUNS = 5;
const MAX_LINES = 200;

export interface SwChatMessage {
  number: number;
  messageId?: string;
  /** Absent where this machine has no text. */
  text?: string;
  /** What the author said next in that step: where the message belongs when no prompt shows it. */
  reply?: string;
}

/** The author's words beside a message within its turn: `sw` records it as delivered before or after the first of them. */
function answerOf(entries: SwTurns["entries"], at: number): string | undefined {
  for (const step of [1, -1]) {
    for (let i = at + step; entries[i] && entries[i]!.kind !== "other" && entries[i]!.step === entries[at]!.step; i += step) {
      if (entries[i]!.kind === "message") return entries[i]!.text;
    }
  }
  return undefined;
}

/** The operator's messages the turn output holds, each once. */
export function swChatMessages(entries: SwTurns["entries"]): SwChatMessage[] {
  const seen = new Set<string>();
  return entries.flatMap((entry, at) => {
    if (entry.kind !== "operator_message" || (entry.messageId && seen.has(entry.messageId))) return [];
    if (entry.messageId) seen.add(entry.messageId);
    const reply = answerOf(entries, at);
    return [{ number: entry.number, ...(entry.messageId ? { messageId: entry.messageId } : {}), ...(entry.text !== undefined ? { text: entry.text } : {}), ...(reply ? { reply } : {}) }];
  });
}

export interface SwChatFrame {
  messages?: SwChatMessage[];
  /** The core's waiting messages; absent where the status does not list them. */
  waiting?: SwWaitingMessage[];
  /** When the read that gave `waiting` began: what was sent before it and is not listed waits no more. */
  waitingAt?: number;
  /** The chat of the change's session is mounted around these (chat/chat-sw.ts). */
  live?: boolean;
  items: SwChatItem[];
  entries: SwInboxEntry[];
  /** The step a run works on now; absent: none is known to. */
  working?: string;
  /** No run works and the change stands on a stop: a waiting message is taken only once it goes on. */
  stopped?: boolean;
  /** No run works on the change. */
  idle?: boolean;
}

interface Line {
  id: string;
  step: string;
  reason: string;
  /** The run broke down or was killed on it. */
  open?: boolean;
  /** The whole line in the WebUI's words, where the reason of `sw` is not shown (core/sw-mission-steps.ts). */
  said?: string;
}

/** These say how a run ended; every other line announces a step that is about to run, or its result (guided). */
const RESULTS = new Set(["stop", "Delivered"]);

/** `exit.json` of a run; null while it works, or when it was killed. */
function exitRecord(folder: string): { code: number | null } | null {
  try {
    const { code } = JSON.parse(readFileSync(path.join(folder, SW_RUN_EXIT), "utf-8")) as { code?: number | null };
    return { code: code ?? null };
  } catch {
    return null;
  }
}

function reports(run: string, text: string): Line[] {
  return text.split("\n").flatMap((raw, index) => {
    const report = swReportedLine(raw);
    return report ? [{ id: `${run}:${index}`, ...report }] : [];
  });
}

/** One run's steps, one line each. `latest`: it may still be working; `working` is then the step it is on. */
function runLines(folder: string, run: string, latest: boolean, change: SwChangeDetail): { lines: Line[]; working?: Line } {
  const ended = exitRecord(folder);
  let log = "";
  try {
    log = swRunTail(folder);
  } catch {
    // no log
  }
  const reported = reports(run, log);
  // A run restarted because Shipwright's own code changed goes on: only the restart that was its last word stays, as a stop.
  const all = reported.flatMap((line, i) =>
    line.step !== "restart" ? [line] : i === reported.length - 1 && ended?.code === SW_RESTART_EXIT ? [{ ...line, step: "stop" }] : []);
  // Handed back (4: guided; 3: a review someone else records), the last step was announced and never run. A reviewer
  // that was unavailable reports under its step (3): that report stays.
  const last = all.at(-1);
  if (last && !RESULTS.has(last.step) && (ended?.code === 4 || (ended?.code === 3 && all.at(-2)?.step !== last.step))) all.pop();

  // A stop keeps its own line: it usually follows a step that was finished.
  const lines: Line[] = [];
  for (const line of all) {
    const before = lines.at(-1);
    // While a run works, a second report of a review does not replace its announcement: it may be why it cannot run.
    if (before?.step === line.step && !RESULTS.has(line.step)) lines[lines.length - 1] = !ended && line.step.startsWith("review-") ? before : { ...before, reason: line.reason };
    else lines.push(line);
  }
  const unrun = ended && ended.code !== 0 && ended.code !== 4 ? swUnrunStep(log) : null;
  if (unrun && lines.at(-1)?.step === unrun) lines[lines.length - 1] = { ...lines.at(-1)!, said: swCouldNotRun(unrun) };

  const tail = lines.at(-1);
  if (!tail || RESULTS.has(tail.step) || [0, 2, 3, 4].includes(ended?.code ?? -1)) return { lines };
  if (!ended && latest && change.run_active !== false) {
    // Working, or nobody knows: either way it is not finished.
    lines.pop();
    return { lines, ...(change.run_active === true ? { working: tail } : {}) };
  }
  tail.open = true; // the run broke down or was killed on it
  return { lines };
}

/** The lines the step alone tells: a delivery names its commit, whatever else the report says. */
function ownWords(line: Line, change: SwChangeDetail): Line {
  if (line.step !== "Delivered") return { ...line, said: line.said ?? swStepSaid(line.step) ?? undefined };
  const revision = change.delivery?.revision;
  return { ...line, said: revision ? `Delivered: ${revision}` : "Delivered" };
}

function stepLines(runs: string, change: SwChangeDetail): { lines: Line[]; working?: Line; cut: boolean } {
  let names: string[];
  try {
    names = readdirSync(runs).sort();
  } catch {
    return { lines: [], cut: false }; // no run was started here
  }
  const shown = names.slice(-MAX_RUNS);
  const read = shown.map((name, i) => runLines(path.join(runs, name), name, i === shown.length - 1, change));
  const lines = read.flatMap((run) => run.lines);
  const cut = names.length > MAX_RUNS || lines.length > MAX_LINES || shown.some((name) => existsSync(path.join(runs, name, SW_RUN_EMPTIED)));
  const working = read.at(-1)?.working;
  return { lines: lines.slice(-MAX_LINES).map((line) => ownWords(line, change)), working: working && ownWords(working, change), cut };
}

const words = (line: Line): string => {
  if (line.said) return line.said;
  const name = line.open ? swStepName(line.step).replace(/:$/, " (not finished):") : swStepName(line.step);
  // A review step reports the digest it reads as its reason: the row names the step, the digest is its tooltip.
  return isDigest(line.reason) ? name.replace(/:$/, "") : `${name} ${line.reason}`;
};
const notice = (id: string, level: "info" | "warn" | "error", text: string): Extract<SwChatItem, { kind: "notice" }> => ({ kind: "notice", id, level, text });

/** No items at all: the change is not read yet. `stopping`: sw's answer to a stop that waits for the current step. */
export function swChatFrame(
  projectId: string,
  { change, error, readAt }: SwChangeSnapshot,
  runs: string,
  stopping: string | null = null,
  turns: SwTurns = { entries: [], error: null },
  /** A write of this server is under way. */
  writing = false,
): SwChatFrame {
  if (!change) {
    return { items: error ? [notice("sw-unread", "error", `Shipwright 2.0 status could not be read: ${error}`)] : [], entries: [] };
  }
  const { lines, working, cut } = stepLines(runs, change);
  const items: SwChatItem[] = lines.map((line) => ({ ...notice(line.id, "info", words(line)), ...(isDigest(line.reason) ? { title: line.reason } : {}) }));
  if (cut) items.unshift(notice("sw-earlier", "info", SW_EARLIER));
  if (!items.length && !turns.entries.some((entry) => entry.kind === "message" || entry.kind === "tool")) items.push(notice("sw-no-steps", "info", SW_NO_STEPS));
  items.push(...swTurnItems(turns, SW_EARLIER));
  const status = { schema_version: 1, changes: [change] } as unknown as SwStatus;
  const entries = swProjectQuestions(projectId, { status, error: null }).filter((entry) => entry.refId === change.id);
  // The card of a stop that only needs Resume gives its reason: the run's last line would say it twice.
  const last = lines.at(-1);
  if (last?.step === "stop" && entries.some((entry) => entry.action?.type === "resume" && entry.action.question === last.reason)) {
    items.splice(items.findIndex((item) => item.id === last.id), 1);
  }
  // Where a card below says why the change holds, the last run is not reported a second time.
  const late = writing ? null : swLateChangeNote(runs, change);
  const warnings = [
    ["sw-approval", swApprovalWait(change)],
    ["sw-records", change.detail_diagnostics?.length ? SW_UNREAD_RECORDS : null],
    ["sw-read-failed", error ? `The last read failed: ${error}` : null],
    ["sw-last-run", stopping ?? late ?? (writing || entries.length ? null : swStandingRunFailure(runs, change))],
  ] as const;
  for (const [id, text] of warnings) if (text) items.push(notice(id, "warn", text));
  const messages = swChatMessages(turns.entries);
  const waiting = swWaitingMessages(change.waiting_messages);
  return { items, entries, ...(messages.length ? { messages } : {}), ...(waiting ? { waiting, ...(readAt !== undefined ? { waitingAt: readAt } : {}) } : {}), ...(working ? { working: words(working) } : {}), 
    // While a write is under way what is held is from before it: nothing is said to be stopped then.
    ...(!writing && change.run_active === false && change.next_step === "stop" ? { stopped: true } : {}), ...(change.run_active === false ? { idle: true } : {}) };
}
