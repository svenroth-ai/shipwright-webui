/*
 * sw-chat.ts — what the chat frame of a Shipwright 2.0 change shows: one line per
 * step of the runs this server started (their output.log), and the change's open
 * question, confirmation and stop as the Inbox lists them. No session stands
 * behind it and nothing is run for it.
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

import type { ChatItem } from "../chat/chat-types.js";
import type { SwChangeDetail, SwChangeSnapshot } from "./sw-change-reader.js";
import { swProjectQuestions, type SwInboxEntry } from "./sw-inbox.js";
import { swLastRunFailure, swReportedLine, swRunTail } from "./sw-last-run.js";
import { SW_RUN_EXIT } from "./sw-runner.js";
import type { SwStatus } from "./sw-status-reader.js";

export const SW_NO_STEPS = "No steps reported";
const MAX_RUNS = 5;
const MAX_LINES = 200;

export interface SwChatFrame {
  items: Array<Extract<ChatItem, { kind: "notice" }>>;
  entries: SwInboxEntry[];
}

interface Line {
  id: string;
  step: string;
  reason: string;
}

const capital = (v: string): string => v.charAt(0).toUpperCase() + v.slice(1);
/** These say how a run ended; every other line announces a step that is about to run. */
const RESULTS = new Set(["stop", "Delivered"]);
function exitCode(folder: string): number | null {
  try {
    return (JSON.parse(readFileSync(path.join(folder, SW_RUN_EXIT), "utf-8")) as { code?: number | null }).code ?? null;
  } catch {
    return null; // still running, or killed
  }
}

/** A guided run does one step and reports it several times (start, then results): one line, the last one. */
const oneLinePerStep = (lines: Line[]): Line[] => lines.filter((line, i) => line.step === "wait" || lines[i + 1]?.step !== line.step);

/** The finished steps of one run. */
function runLines(folder: string, run: string, guided: boolean): Line[] {
  const lines: Line[] = [];
  let text: string;
  try {
    text = swRunTail(folder);
  } catch {
    return lines; // no log
  }
  for (const [index, raw] of text.split("\n").entries()) {
    const report = swReportedLine(raw);
    if (!report) continue;
    const last = lines.at(-1);
    // A waiting loop repeats itself.
    if (report.step === "wait" && last?.step === "wait" && last.reason === report.reason) continue;
    lines.push({ id: `${run}:${index}`, ...report });
  }
  // The loop announces a step before it runs it: an announcement no result line followed is not a finished step,
  // whether the run still works, handed back, broke down or was killed.
  if (lines.length > 0 && !RESULTS.has(lines[lines.length - 1].step)) {
    // A reviewer that was unavailable reports why under its step (exit 3): that stays, its announcement goes.
    const reported = lines.at(-2)?.step === lines[lines.length - 1].step && exitCode(folder) === 3;
    lines.splice(reported ? -2 : -1, 1);
  }
  return guided ? oneLinePerStep(lines) : lines;
}

function stepLines(runs: string, guided: boolean): Line[] {
  let names: string[];
  try {
    names = readdirSync(runs).sort().slice(-MAX_RUNS);
  } catch {
    return []; // no run was started here
  }
  return names
    .flatMap((name) => runLines(path.join(runs, name), name, guided))
    .slice(-MAX_LINES);
}

/** No items at all: the change is not read yet. */
export function swChatFrame(projectId: string, { change, error }: SwChangeSnapshot, runs: string): SwChatFrame {
  if (!change) {
    const text = `Shipwright 2.0 status could not be read: ${error}`;
    return { items: error ? [{ kind: "notice", id: "sw-unread", level: "error", text }] : [], entries: [] };
  }
  const lines = stepLines(runs, change.mode === "guided");
  const items: SwChatFrame["items"] = lines.length
    ? lines.map((line) => ({ kind: "notice", id: line.id, level: "info", text: `${capital(line.step)}: ${line.reason}` }))
    : [{ kind: "notice", id: "sw-no-steps", level: "info", text: SW_NO_STEPS }];
  const status = { schema_version: 1, changes: [change] } as unknown as SwStatus;
  const entries = swProjectQuestions(projectId, { status, error: null }).filter((entry) => entry.refId === change.id);
  // What the Mission feed, whose place the frame takes, says about a failed read or a run that broke down. Where a
  // card below says why the change holds, or a run works on it, the last run is not reported a second time.
  const lastRun = entries.length || change.run_active === true ? null : swLastRunFailure(runs, (change.steps ?? []).map((step) => step.time ?? undefined));
  for (const [id, text] of [["sw-read-failed", error && `The last read failed: ${error}`], ["sw-last-run", lastRun]] as const) {
    if (text) items.push({ kind: "notice", id, level: "warn", text });
  }
  return { items, entries };
}
