/*
 * sw-chat.ts — what the chat frame of a Shipwright 2.0 change shows: one line per
 * step of the runs this server started (their output.log), and the change's open
 * question, confirmation and stop as the Inbox lists them. No session stands
 * behind it and nothing is run for it.
 */
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";

import type { ChatItem } from "../chat/chat-types.js";
import type { SwChangeDetail, SwChangeSnapshot } from "./sw-change-reader.js";
import { swProjectQuestions, type SwInboxEntry } from "./sw-inbox.js";
import { swReportedLine, swRunTail } from "./sw-last-run.js";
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

/** The finished steps of one run; while it still works, the announced last step is not one yet. */
function runLines(folder: string, run: string, working: boolean): Line[] {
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
  if (working && lines.length > 0 && !RESULTS.has(lines[lines.length - 1].step)) lines.pop();
  return lines;
}

function stepLines(runs: string, runActive: unknown): Line[] {
  let names: string[];
  try {
    names = readdirSync(runs).sort().slice(-MAX_RUNS);
  } catch {
    return []; // no run was started here
  }
  return names
    .flatMap((name, i) => {
      const folder = path.join(runs, name);
      const working = i === names.length - 1 && runActive !== false && !existsSync(path.join(folder, SW_RUN_EXIT));
      return runLines(folder, name, working);
    })
    .slice(-MAX_LINES);
}

/** No items at all: the change is not read yet. */
export function swChatFrame(projectId: string, { change, error }: SwChangeSnapshot, runs: string): SwChatFrame {
  if (!change) {
    const text = `Shipwright 2.0 status could not be read: ${error}`;
    return { items: error ? [{ kind: "notice", id: "sw-unread", level: "error", text }] : [], entries: [] };
  }
  const lines = stepLines(runs, change.run_active);
  const items: SwChatFrame["items"] = lines.length
    ? lines.map((line) => ({ kind: "notice", id: line.id, level: "info", text: `${capital(line.step)}: ${line.reason}` }))
    : [{ kind: "notice", id: "sw-no-steps", level: "info", text: SW_NO_STEPS }];
  const status = { schema_version: 1, changes: [change] } as unknown as SwStatus;
  const entries = swProjectQuestions(projectId, { status, error: null }).filter((entry) => entry.refId === change.id);
  return { items, entries };
}
