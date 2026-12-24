/*
 * chat-reconnect-test-deps.ts — a restart for the tests (FR-01.86): one manager writes the record and shuts down, a second one
 * with a fresh reader of the same file plans and runs the reconnect. Test-only helper.
 */
import { mkdtempSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { vi } from "vitest";

import { initLine } from "./chat-fake-child.js";
import { ChatLiveRecord, liveRecordFile, type LiveState } from "./chat-live-record.js";
import { ChatManager } from "./chat-manager.js";
import { planReconnect, type ReconnectProbes } from "./chat-restart-reconnect.js";
import { harness, makeTask, sendAs, type Harness } from "./chat-test-deps.js";

export const uuidOf = (i: number) => `${String(i).padStart(8, "0")}-2222-4333-8444-555555555555`;
export const pause = (ms = 40) => new Promise((r) => setTimeout(r, ms));

/** No process holds anything and no pid lives, unless a test says so. */
export const nobody: ReconnectProbes = { sessionHolder: async () => null, isPidAlive: () => false, processStart: async () => null, fileStartComparable: false, uptimeSec: () => 1e9 };

export function captureLog(): { lines: string[]; of(part: string): Record<string, unknown>[] } {
  const lines: string[] = [];
  vi.restoreAllMocks();
  for (const m of ["log", "warn"] as const) vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void lines.push(a.map(String).join(" ")));
  return { lines, of: (part) => lines.filter((l) => l.includes(part)).map((l) => JSON.parse(l) as Record<string, unknown>) };
}

/** A harness with `ids` as tasks, each with an earlier conversation that nobody has written to for an hour. */
export function world(...ids: string[]) {
  const h = harness();
  h.state.sessionMtime = h.state.clock - 3_600_000;
  h.tasks.clear();
  ids.forEach((id, i) => h.tasks.set(id, makeTask({ taskId: id, sessionUuid: uuidOf(i + 1) }, h.cwd)));
  const at = liveRecordFile(mkdtempSync(path.join(os.tmpdir(), "chat-reconnect-")), 3847);
  return { h, at };
}

export const recordOf = (h: Harness, at: string) => new ChatLiveRecord(at, { now: () => h.deps.now() });
export const onDisk = (at: string): LiveState => JSON.parse(readFileSync(at, "utf8")) as LiveState;

/** A running server: a manager that writes the record. */
export function server(h: Harness, at: string, setting = false) {
  const mgr = new ChatManager(h.deps);
  const record = recordOf(h, at);
  mgr.lifecycle.use(record);
  mgr.remote.noteSetting(setting);
  const say = (id: string) => sendAs(mgr, id, { type: "send", text: "hi" });
  const flush = () => mgr.lifecycle.flush(5_000);
  const stop = async () => { await flush(); mgr.killAll(); await flush(); };
  return { mgr, record, say, flush, stop };
}

/** The server before the restart: every listed chat runs, with Remote Control switched by hand or not at all. */
export async function before(h: Harness, at: string, chats: Record<string, boolean | null>, setting = false) {
  const s = server(h, at, setting);
  for (const [id, own] of Object.entries(chats)) {
    await s.say(id);
    if (own !== null) s.mgr.remote.set(id, own);
  }
  await s.stop();
  return h.children.length;
}

/** The server after it: a new manager, a fresh reader of the record. */
export function after(h: Harness, at: string, setting = false, probes: Partial<ReconnectProbes> = {}) {
  const mgr = new ChatManager(h.deps);
  const record = recordOf(h, at);
  const run = planReconnect(mgr, record, h.deps, async () => mgr.remote.noteSetting(setting), { ...nobody, ...probes });
  const stored = async () => { await record.flush(); return Object.keys(onDisk(at).chats).sort(); };
  return { mgr, record, run, stored };
}

export const answerInitialize = (h: Harness, i: number) => {
  const child = h.children[i]!;
  const req = child.sentAll.find((m) => (m.request as { subtype?: string } | undefined)?.subtype === "initialize")!;
  child.line({ type: "control_response", response: { subtype: "success", request_id: req.request_id, response: { commands: [] } } });
};

/** Answers every new child until the run is done. */
export async function finish(h: Harness, from: number, run: Promise<void>) {
  let done = false;
  void run.then(() => { done = true; });
  const answered = new Set<number>();
  while (!done) {
    for (let i = from; i < h.children.length; i++) if (!answered.has(i)) { answered.add(i); answerInitialize(h, i); }
    await pause(20);
  }
}

/** Like `finish`, and prints the start line and the replayed message for a child that got one, as the CLI does. */
export async function finishStarted(h: Harness, from: number, run: Promise<void>) {
  let done = false;
  void run.then(() => { done = true; });
  const answered = new Set<number>();
  const started = new Set<number>();
  while (!done) {
    for (let i = from; i < h.children.length; i++) {
      if (!answered.has(i)) { answered.add(i); answerInitialize(h, i); }
      const sent = h.children[i]!.sent.find((m) => m.type === "user");
      if (!started.has(i) && sent) {
        started.add(i);
        const argv = h.calls[i]!.argv;
        h.children[i]!.line(initLine({ session_id: argv[argv.indexOf("--resume") + 1] }));
        h.children[i]!.line({ type: "user", message: sent.message, uuid: sent.uuid, isReplay: true });
      }
    }
    await pause(20);
  }
}
