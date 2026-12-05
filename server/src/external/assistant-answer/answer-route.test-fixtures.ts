/*
 * answer-route.test-fixtures.ts — the answer route with a recording pty
 * manager, a real transcript file and the real audit file in a throwaway
 * temp folder (never the real ~/.claude or ~/.shipwright-webui). No process
 * is started.
 */
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Hono } from "hono";
import { vi } from "vitest";

import type { DaemonTokenCheck } from "../../core/leadwright-daemon-token.js";
import type { LeadwrightStateResult } from "../../core/leadwright-state-reader.js";
import type { LeadwrightWatch } from "../../core/leadwright-state-watched-by.js";
import type { ExternalTask } from "../../core/sdk-sessions-store.js";
import { fileAnswerAudit, type AnswerAudit } from "./answer-audit.js";
import { fileAnswerItems, type AnswerItemStore } from "./answer-items.js";
import { registerAnswerRoutes } from "./answer-route.js";

export const TASK_ID = "5b1d7c2e-1111-4222-8333-944455556666";
export const SESSION_UUID = "8e2f0c1a-aaaa-4bbb-8ccc-dddddddddddd";
export const WATCHER = "watcher";
export const TOKEN = "W".repeat(43);
export const DAEMON = { "x-leadwright-daemon-token": TOKEN, "content-type": "application/json" };
export const T0 = Date.parse("2026-12-02T10:00:00Z");

/** Claude Code's idle input box. */
export const PROMPT_SCREEN = ["╭────────────────────────────╮", "│ >                          │", "╰────────────────────────────╯", "  ? for shortcuts"].join("\n");
/** A single-question AskUserQuestion picker as the spike saw it (CLI 2.1.332). */
export const MENU_SCREEN = [
  "────────────────────────────────────────",
  " ☐ Color",
  "",
  "Pick a color",
  "",
  "❯ 1. Red        2. Green        3. Blue        4. Type something.        5. Chat about this",
  "Enter to select · ↑/↓ to navigate · Esc to cancel",
].join("\n");
export const PERMISSION_SCREEN = [" Bash command", "   rm -rf build", " Do you want to proceed?", " ❯ 1. Yes", "   2. No", " Esc to cancel"].join("\n");
export const TRUST_SCREEN = [" Do you trust the files in this folder?", " ❯ 1. Yes, proceed", "   2. No, exit", " Enter to confirm · Esc to exit"].join("\n");

export const userEntry = (uuid: string, text = "hello") => ({ type: "user", uuid, message: { role: "user", content: text } });
export const assistantText = (uuid: string, text = "Shall I publish?") => ({ type: "assistant", uuid, message: { role: "assistant", content: [{ type: "text", text }] } });
export const askEntry = (uuid: string, toolUseId: string, questions: unknown[] = [{ question: "Pick a color", header: "Color", multiSelect: false, options: [{ label: "Red" }, { label: "Green" }, { label: "Blue" }] }]) => ({
  type: "assistant",
  uuid,
  message: { role: "assistant", content: [{ type: "tool_use", id: toolUseId, name: "AskUserQuestion", input: { questions } }] },
});
export const toolResult = (uuid: string, toolUseId: string) => ({ type: "user", uuid, message: { role: "user", content: [{ type: "tool_result", tool_use_id: toolUseId, content: "Green" }] } });

export interface HarnessOptions {
  state?: LeadwrightStateResult;
  task?: Partial<ExternalTask>;
  screen?: string | null;
  lastInputAt?: number | null;
  ptyProgram?: string | null;
  transcript?: unknown[] | null;
  /** Runs while the route awaits the transcript lookup (between its first checks and its last ones). */
  duringLookup?: (h: { setLastInput(ms: number): void; appendTranscript(e: unknown): void; setScreen(s: string): void; setState(s: LeadwrightStateResult): void }) => void;
  audit?: AnswerAudit;
  items?: AnswerItemStore;
  /** Called on every landed poll; return entries to append to the transcript then. */
  onLandPoll?: () => unknown[];
}

export function stateWith(over: { stage?: string; status?: string; watcher?: string | null; watchedByInvalid?: string; items?: Record<string, unknown>; itemsInvalid?: string } = {}): LeadwrightStateResult {
  const assistants = { [WATCHER]: { name: "Weekly watcher", status: over.status ?? "active", stage: over.stage ?? "acts" } as never };
  const watchedBy: Record<string, LeadwrightWatch> = over.watcher === null ? {} : { [TASK_ID]: { assistant: over.watcher ?? WATCHER, setBy: "operator" as const, at: "2026-12-02T09:00:00Z" } };
  return { ok: true, state: { schemaVersion: 1, assistants, watchedBy, ...(over.watchedByInvalid ? { watchedByInvalid: over.watchedByInvalid } : {}), ...(over.items ? { items: over.items as never } : {}), ...(over.itemsInvalid ? { itemsInvalid: over.itemsInvalid } : {}) } };
}

export function answerHarness(o: HarnessOptions = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), "wu11-"));
  const transcriptFile = path.join(dir, `${SESSION_UUID}.jsonl`);
  const lines = o.transcript === undefined ? [userEntry("u-1"), assistantText("a-1")] : o.transcript;
  if (lines !== null) writeFileSync(transcriptFile, lines.map((l) => `${JSON.stringify(l)}\n`).join(""));
  const appendTranscript = (e: unknown) => appendFileSync(transcriptFile, `${JSON.stringify(e)}\n`);
  let nowMs = T0;
  let lastInput = o.lastInputAt ?? null;
  let screen = o.screen === undefined ? PROMPT_SCREEN : o.screen;
  let state = o.state ?? stateWith();
  const meta = { taskId: TASK_ID, cwd: dir, shell: o.ptyProgram === undefined ? path.join(dir, "claude.exe") : (o.ptyProgram ?? ""), shellKind: "unknown" };
  const writes: { data: string; from: string | undefined }[] = [];
  const ptyManager = {
    get: vi.fn(() => (o.ptyProgram === null ? undefined : (meta as never))),
    write: vi.fn((_id: string, data: string, from?: "operator" | "server", onDone?: (err?: Error) => void) => {
      writes.push({ data, from });
      onDone?.();
    }),
    lastInputAt: vi.fn(() => lastInput),
    writeIdle: vi.fn(() => true),
    peekTerminalText: vi.fn(() => screen),
  };
  const row = { taskId: TASK_ID, sessionUuid: SESSION_UUID, title: "Weekly plan", state: "awaiting_external_start", claimedBy: WATCHER, ...o.task } as ExternalTask;
  const audit = o.audit ?? fileAnswerAudit(dir);
  const items = o.items ?? fileAnswerItems(dir);
  const verifyToken = vi.fn((p: string): DaemonTokenCheck => (p === TOKEN ? { ok: true } : { ok: false, reason: "token_mismatch", message: "no" }));
  const app = new Hono();
  registerAnswerRoutes(app, {
    store: { get: (id: string) => (id === TASK_ID ? row : undefined) },
    ptyManager: ptyManager as never,
    leadsRoot: path.join(dir, "leads"),
    readState: () => state,
    verifyToken,
    transcriptPath: async () => {
      o.duringLookup?.({ setLastInput: (ms) => (lastInput = ms), appendTranscript, setScreen: (s) => (screen = s), setState: (s) => (state = s) });
      return lines === null ? null : transcriptFile;
    },
    audit,
    items,
    now: () => nowMs,
    sleep: async (ms) => {
      for (const e of o.onLandPoll?.() ?? []) appendTranscript(e);
      nowMs += ms;
    },
    landTimeoutMs: 2_000,
  });
  const post = (body: unknown, headers: Record<string, string> = DAEMON) =>
    app.request(`/api/external/tasks/${TASK_ID}/answer`, { method: "POST", headers, body: typeof body === "string" ? body : JSON.stringify(body) });
  const lines$ = () => app.request(`/api/external/tasks/${TASK_ID}/answers`);
  return {
    post,
    lines: lines$,
    writes,
    ptyManager,
    audit,
    items,
    dir,
    verifyToken,
    transcriptFile,
    appendTranscript,
    advance: (ms: number) => (nowMs += ms),
    setScreen: (s: string | null) => (screen = s),
    setLastInput: (ms: number | null) => (lastInput = ms),
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  };
}
export type AnswerHarness = ReturnType<typeof answerHarness>;
