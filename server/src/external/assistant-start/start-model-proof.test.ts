import { writeFileSync } from "node:fs";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AssistantSessionRecord } from "../../core/task-assistant-session.js";
import type { LeadwrightStateResult } from "../../core/leadwright-state-reader.js";
import type { PtySpawnOpts } from "../../terminal/pty-manager.js";
import { makeAssistant } from "../../test/leadwright-state-fixture.js";
import { ASSISTANT, makeLeadsFixture, SESSION_UUID, specReply } from "./assistant-start.test-fixtures.js";
import { budgetReceiptPath } from "./model-proof.js";
import { harness, TOKEN } from "./start-route.test-fixtures.js";

const clock = Date.parse("2026-12-01T10:00:00.000Z");
const budget = { window: "rolling-7d" as const, usd: 10, launch_model: "claude-sonnet-5-5" };
const daemon = { "x-leadwright-daemon-token": TOKEN };
const firstPrompt = "/content:content-plan Plan the week - three posts";
let fx: ReturnType<typeof makeLeadsFixture>;

beforeEach(() => {
  fx = makeLeadsFixture();
  fx.settingsPath = path.join(fx.settingsDir, "task-" + "a".repeat(32) + "-" + "b".repeat(16) + ".json");
  writeFileSync(fx.settingsPath, "{}");
});
afterEach(() => fx.cleanup());

function setup(mode: "start" | "resume", changes: {
  receipt?: Record<string, unknown> | null;
  reply?: Record<string, unknown>;
  afterSpawn?: Record<string, unknown>;
  prior?: AssistantSessionRecord;
  writeError?: string;
  replaceOnWrite?: boolean;
  terminalText?: string;
} = {}) {
  const spec = { version: 1, model: budget.launch_model, sessionId: SESSION_UUID, mode, issuedAt: clock, usd: 10,
    pauseAt: 0.85, hardStopAt: 0.95, priceAsOf: "2026-12-15", stage: "watches", ...changes.reply };
  let record = makeAssistant(ASSISTANT, { budget });
  const state = (): LeadwrightStateResult => ({ ok: true, state: { schemaVersion: 1, assistants: { [ASSISTANT]: record as never } } });
  let ready: (() => boolean) | undefined;
  const h = harness(fx, {
    readState: state, reply: { kind: "ok", reply: specReply(fx, { modelProof: spec }) as never },
    ...(mode === "resume" ? { transcript: true, task: {
      state: "awaiting_external_start",
      launchedAt: "2026-12-01T09:00:00.000Z",
      assistantSession: changes.prior ?? { runId: "s0", assistant: ASSISTANT, mode: "start", startedAt: "2026-12-01T09:00:00.000Z",
        owner: { pid: 123, instance: "previous" }, interruptedAt: "2026-12-01T09:02:00.000Z", interruptReason: "process_exited" },
    } } : {}),
    modelProof: { waitMs: 80, terminalText: changes.terminalText, writeError: changes.writeError, replaceOnWrite: changes.replaceOnWrite, spawn: (opts: PtySpawnOpts) => {
      ready = opts.inputReady;
      expect(ready?.()).toBe(false);
      if (changes.afterSpawn !== undefined) record = { ...record, ...changes.afterSpawn };
      if (changes.receipt !== null) writeFileSync(budgetReceiptPath(fx.settingsPath)!, JSON.stringify({
        version: 1, model: budget.launch_model, sessionId: SESSION_UUID, mode, issuedAt: clock, observedAt: clock,
        verified: true, ...changes.receipt,
      }));
    } },
  });
  return { ...h, get ready() { return ready?.(); } };
}

describe("capped assistant terminal admission", () => {
  // @covers FR-01.10
  it("requires a matching receipt and a genuinely empty manual prompt before the first write", async () => {
    const screen = "❯\n──────────\n⏸ manual mode on · ? for shortcuts · ← for agents";
    const h = setup("start", { terminalText: screen });
    expect((await h.post(daemon)).status).toBe(200);
    expect(h.write).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.10
  it.each(["start", "resume"] as const)("admits a priced %s after matching native evidence and keeps the paid prompt out of argv", async (mode) => {
    const h = setup(mode);
    const res = await h.post(daemon);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ mode });
    expect(h.runCli.mock.calls).toHaveLength(1);
    const argv = h.spawn.mock.calls[0][1]?.claude?.args ?? [];
    const modelIndex = argv.indexOf("--model");
    expect(modelIndex).toBeGreaterThanOrEqual(0);
    expect(argv[modelIndex + 1]).toBe(budget.launch_model);
    expect(argv).not.toContain("--fallback-model");
    expect(argv).not.toContain(firstPrompt);
    expect(h.ready).toBe(true);
    if (mode === "start") expect(h.write).toHaveBeenCalledExactlyOnceWith(h.row().taskId, firstPrompt + "\r", "server", expect.any(Function), expect.any(Function));
    else expect(h.write).not.toHaveBeenCalled();
  });

  // @covers FR-01.10
  it.each([
    ["manual draft", { terminalText: "❯ draft\n──────────\n⏸ manual mode on · ? for shortcuts · ← for agents" }],
    ["manual prompt without proof", { receipt: null, terminalText: "❯\n──────────\n⏸ manual mode on · ? for shortcuts · ← for agents" }],
    ["missing", { receipt: null }],
    ["substituted", { receipt: { verified: false, model: "claude-sonnet-5" } }],
    ["sign-in screen", { terminalText: "Choose a login method\n  Claude account\n  Anthropic Console" }],
    ["late", { receipt: { observedAt: clock + 1 } }],
    ["stale", { receipt: { issuedAt: clock - 50_000 } }],
    ["different launch", { receipt: { mode: "resume" } }],
    ["changed stage", { afterSpawn: { stage: "acts" } }],
    ["changed model", { afterSpawn: { budget: { ...budget, launch_model: "claude-haiku-4-5" } } }],
    ["changed limit", { afterSpawn: { budget: { ...budget, usd: 0 } } }],
  ] as const)("keeps input blocked and closes the terminal for %s evidence", async (_name, changes) => {
    const h = setup("start", changes);
    const res = await h.post(daemon);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "assistant_model_unverified" });
    expect(h.ready).toBe(false);
    expect(h.kill).toHaveBeenCalledExactlyOnceWith(h.row().taskId);
    expect(h.write).not.toHaveBeenCalled();
  });

  // @covers FR-01.10
  it.each(["claude-sonnet-4-6", "claude-sonnet-5", "sonnet"])("refuses a process when the launch plan reports %s", async (model) => {
    const h = setup("start", { reply: { model } });
    const response = await h.post(daemon);
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "assistant_model_unverified" });
    expect(h.spawn).not.toHaveBeenCalled();
    expect(h.write).not.toHaveBeenCalled();
  });

  // @covers FR-01.10
  it.each([{ writeError: "write refused" }, { replaceOnWrite: true }])("keeps delivery ambiguous if the write fails or its terminal is replaced", async (changes) => {
    const h = setup("start", changes);
    const result = await h.post(daemon);
    expect(result.status).toBe(409);
    expect(await result.json()).toEqual({ error: "assistant_prompt_outcome_unknown" });
    expect(h.write).toHaveBeenCalledTimes(1);
    expect(h.row().assistantSession?.initialPrompt).toBe("dispatching");
    expect(h.kill).toHaveBeenCalledTimes(changes.replaceOnWrite ? 0 : 1);
    const prior: AssistantSessionRecord = { ...h.row().assistantSession!, interruptedAt: new Date(clock).toISOString() };
    const retried = setup("resume", { prior });
    expect(await (await retried.post(daemon)).json()).toEqual({ error: "assistant_prompt_outcome_unknown" });
    expect(retried.spawn).not.toHaveBeenCalled();
  });

  // @covers FR-01.10
  it("sends the still-pending first prompt on retry even when an unproductive transcript exists", async () => {
    const first = setup("start", { receipt: null });
    expect((await first.post(daemon)).status).toBe(409);
    expect(first.row().assistantSession?.initialPrompt).toBe("pending");
    expect(first.write).not.toHaveBeenCalled();
    const prior: AssistantSessionRecord = { ...first.row().assistantSession!, interruptedAt: new Date(clock).toISOString() };
    const resumed = setup("resume", { prior });
    expect((await resumed.post(daemon)).status).toBe(200);
    expect(resumed.spawn.mock.calls[0][1]?.claude?.args.slice(0, 2)).toEqual(["--resume", SESSION_UUID]);
    expect(resumed.row().assistantSession?.initialPrompt).toBe("dispatched");
    expect(resumed.write).toHaveBeenCalledExactlyOnceWith(resumed.row().taskId, firstPrompt + "\r", "server", expect.any(Function), expect.any(Function));
  });

  // @covers FR-01.10
  it("refuses a launch spec for a different price model before spawning", async () => {
    const h = setup("start", { reply: { model: "claude-haiku-4-5" } });
    expect((await h.post(daemon)).status).toBe(409);
    expect(h.spawn).not.toHaveBeenCalled();
  });
});
