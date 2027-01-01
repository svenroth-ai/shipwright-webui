import { writeFileSync } from "node:fs";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AssistantSessionRecord } from "../../core/task-assistant-session.js";
import type { LeadwrightStateResult } from "../../core/leadwright-state-reader.js";
import { ChunkedPtyWriter } from "../../terminal/pty-write-chunker.js";
import type { PtySpawnOpts } from "../../terminal/pty-manager.js";
import { makeAssistant } from "../../test/leadwright-state-fixture.js";
import { ASSISTANT, makeLeadsFixture, SESSION_UUID, specReply } from "./assistant-start.test-fixtures.js";
import { hashOf } from "../assistant-answer/answer-text.js";
import { budgetReceiptPath } from "./model-proof.js";
import { harness, TOKEN } from "./start-route.test-fixtures.js";

const clock = Date.parse("2026-12-01T10:00:00.000Z");
const budget = { window: "rolling-7d" as const, usd: 10, launch_model: "claude-sonnet-5-5" };
const daemon = { "x-leadwright-daemon-token": TOKEN };
const firstPrompt = "/content:content-plan Plan the week - three posts";
const resumeIdle = "❯\n──────────\n\n⏸ manual mode on · ← for agents\n\n";
let fx: ReturnType<typeof makeLeadsFixture>;

beforeEach(() => {
  fx = makeLeadsFixture();
  fx.settingsPath = path.join(fx.settingsDir, "task-" + "a".repeat(32) + "-" + "b".repeat(16) + ".json");
  writeFileSync(fx.settingsPath, "{}");
});
afterEach(() => fx.cleanup());

function setup(mode: "start" | "resume", changes: {
  receipt?: Record<string, unknown> | null;
  acceptance?: Record<string, unknown> | null;
  changed?: "startup" | "draft" | "accepted";
  premature?: boolean;
  transcript?: boolean;
  draft?: string;
  prompt?: string;
  reply?: Record<string, unknown>;
  afterSpawn?: Record<string, unknown>;
  prior?: AssistantSessionRecord;
  writeError?: string;
  replaceOnWrite?: boolean;
  terminalText?: string;
} = {}) {
  const prompt = changes.prompt ?? firstPrompt;
  const markChanged = () => writeFileSync(fx.settingsPath.replace(/\.json$/, ".model-changed"), "");
  const submit = () => {
    if (changes.acceptance !== null) writeFileSync(fx.settingsPath.replace(/\.json$/, ".prompt-accepted.json"), JSON.stringify({
      version: 1, sessionId: SESSION_UUID, mode, model: budget.launch_model, issuedAt: clock, observedAt: clock,
      promptSha256: hashOf(prompt), ...changes.acceptance,
    }));
  };
  const spec = { promptSha256: mode === "start" || changes.prior?.initialPrompt === "pending" ? hashOf(prompt) : null, version: 1, model: budget.launch_model, sessionId: SESSION_UUID, mode, issuedAt: clock, usd: 10,
    pauseAt: 0.85, hardStopAt: 0.95, priceAsOf: "2026-12-15", stage: "watches", ...changes.reply };
  let record = makeAssistant(ASSISTANT, { budget });
  const state = (): LeadwrightStateResult => ({ ok: true, state: { schemaVersion: 1, assistants: { [ASSISTANT]: record as never } } });
  let ready: (() => boolean) | undefined;
  const h = harness(fx, {
    readState: state, reply: { kind: "ok", reply: specReply(fx, { modelProof: spec, firstPromptLine: prompt }) as never },
    ...(mode === "resume" ? { transcript: changes.transcript ?? true, task: {
      state: "awaiting_external_start",
      launchedAt: "2026-12-01T09:00:00.000Z",
      assistantSession: changes.prior ?? { runId: "s0", assistant: ASSISTANT, mode: "start", startedAt: "2026-12-01T09:00:00.000Z",
        owner: { pid: 123, instance: "previous" }, interruptedAt: "2026-12-01T09:02:00.000Z", interruptReason: "process_exited" },
    } } : {}),
    modelProof: { waitMs: 80, terminalText: changes.terminalText, writeError: changes.writeError, replaceOnWrite: changes.replaceOnWrite, echo: (data) => {
      if (data === "\r") submit();
      if (changes.changed === (data === "\r" ? "accepted" : "draft")) markChanged();
      return changes.draft ?? "❯ " + data + "\n──────────\n⏸ manual mode on · ? for shortcuts · ← for agents";
    }, spawn: (opts: PtySpawnOpts) => {
      if (changes.premature) submit();
      if (changes.changed === "startup") markChanged();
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
    expect(h.write).toHaveBeenCalledTimes(2);
  });

  // @covers FR-01.10
  it.each(["start", "resume"] as const)("admits a priced %s after matching native evidence and keeps the paid prompt out of argv", async (mode) => {
    const h = setup(mode, mode === "resume" ? { terminalText: resumeIdle } : {});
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
    if (mode === "start") expect(h.write.mock.calls.map((call) => call[1])).toEqual([firstPrompt, "\r"]);
    else expect(h.write).not.toHaveBeenCalled();
  });

  // @covers FR-01.10
  it.each([
    ["draft-only footer on bare glyph", { terminalText: "❯\n──────────\n⏸ manual mode on" }],
    ["resume status on startup", { terminalText: resumeIdle }],
    ["manual draft", { terminalText: "❯ draft\n──────────\n⏸ manual mode on · ? for shortcuts · ← for agents" }],
    ["model changed despite receipt", { changed: "startup" }],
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
  it.each([firstPrompt, firstPrompt + " synthetic".repeat(204)])("resumes pending input with one empty status row %#", async (prompt) => {
    const first = setup("start", { receipt: null, prompt });
    expect((await first.post(daemon)).status).toBe(409);
    expect(first.row().assistantSession?.initialPrompt).toBe("pending");
    expect(first.write).not.toHaveBeenCalled();
    const prior: AssistantSessionRecord = { ...first.row().assistantSession!, interruptedAt: new Date(clock).toISOString() };
    const draft = "❯ " + prompt.match(/.{1,110}/g)!.join("\n  ") + "\n──────────\n\n⏸ manual mode on";
    const resumed = setup("resume", { prior, terminalText: resumeIdle, prompt, draft });
    expect((await resumed.post(daemon)).status).toBe(200);
    expect(resumed.spawn.mock.calls[0][1]?.claude?.args.slice(0, 2)).toEqual(["--resume", SESSION_UUID]);
    expect(resumed.row().assistantSession?.initialPrompt).toBe("dispatched");
    expect(resumed.write.mock.calls.map((call) => call[1])).toEqual([prompt, "\r"]);
  });

  // @covers FR-01.10
  it("refuses a launch spec for a different price model before spawning", async () => {
    const h = setup("start", { reply: { model: "claude-haiku-4-5" } });
    expect((await h.post(daemon)).status).toBe(409);
    expect(h.spawn).not.toHaveBeenCalled();
  });

  // @covers FR-01.10
  it.each([
    ["model changed before Enter", { changed: "draft" }, 1],
    ["model changed after Enter", { changed: "accepted" }, 2],
    ["missing", { acceptance: null }, 2],
    ["mismatched digest", { acceptance: { promptSha256: hashOf("other") } }, 2],
    ["foreign session", { acceptance: { sessionId: "other" } }, 2],
    ["earlier launch", { acceptance: { issuedAt: clock - 1 } }, 2],
    ["premature receipt", { premature: true }, 0],
    ["busy terminal", { draft: "esc to interrupt" }, 1],
    ["interrupted", { draft: "❯ " + firstPrompt + "\n──────────\n⏸ manual mode on · ? for shortcuts · ← for agents\nesc to interrupt" }, 1],
    ["resume status row on start", { draft: "❯ " + firstPrompt + "\n──────────\n\n⏸ manual mode on" }, 1],
    ["unknown footer", { draft: "❯ " + firstPrompt + "\n──────────\n⏸ manual mode on." }, 1],
    ["busy short footer", { draft: "esc to interrupt\n❯ " + firstPrompt + "\n──────────\n⏸ manual mode on" }, 1],
    ["menu short footer", { draft: "Enter to confirm\n❯ " + firstPrompt + "\n──────────\n⏸ manual mode on" }, 1],
    ["wrong draft", { draft: "❯ wrong\n──────────\n⏸ manual mode on · ? for shortcuts · ← for agents" }, 1],
  ] as const)("refuses %s and never retries Enter", async (_label, changes, writes) => {
    const h = setup("start", changes);
    expect(await (await h.post(daemon)).json()).toEqual({ error: "assistant_prompt_outcome_unknown" });
    expect(h.write).toHaveBeenCalledTimes(writes);
    expect(h.row().assistantSession?.initialPrompt).toBe("dispatching");
    expect(h.ready).toBe(false);
  });

  // @covers FR-01.10
  it.each([
    ["⏸ manual mode on", true],
    ["⏸ manual mode on", false],
    ["⏸ manual mode on · ? for shortcuts · ← for agents", true],
  ] as const)("checks the full digest for a clipped %s draft (matching %s)", async (footer, matching) => {
    const prefix = firstPrompt + "ü";
    const filler = Array.from({ length: 220 }, (_, i) => " item" + i.toString(16).padStart(4, "0")).join("");
    const prompt = prefix + filler.slice(0, 1891 - Buffer.byteLength(prefix));
    const tail = prompt.replace(/\s/g, "").slice(-829);
    const rows = tail.match(/.{1,93}/g)!.map((row) => row.match(/.{1,12}/g)!.join(" "));
    const draft = ["Ready", "Workspace", "Context", "──────────", "clipped", ...rows, "─".repeat(120), footer].join("\n");
    const h = setup("start", { prompt, draft, acceptance: { promptSha256: hashOf(matching ? prompt : tail) } });
    const chunks: string[] = [];
    const writer = new ChunkedPtyWriter();
    const entry = { pty: { write: (data: string) => { chunks.push(data); } } };
    const write = h.write.getMockImplementation()!;
    let drained = 0;
    let submitted = 0;
    h.write.mockImplementation((id, data, from, done) => {
      if (data === "\r") submitted = performance.now();
      writer.write(entry, data, (error) => {
        if (error) return done?.(error);
        if (data === prompt) drained = performance.now();
        write(id, data, from, done);
      });
    });
    expect((await h.post(daemon)).status).toBe(matching ? 200 : 409);
    expect(chunks).toHaveLength(5);
    expect(chunks.join("")).toBe(prompt + "\r");
    expect(submitted - drained).toBeGreaterThanOrEqual(400);
    expect(h.write.mock.calls.map((call) => call[1])).toEqual([prompt, "\r"]);
  });

  // @covers FR-01.10
  it.each([undefined, "wrong"])("requires the launch digest before spawn (%s)", async (promptSha256) => {
    const h = setup("start", { reply: { promptSha256 } });
    expect((await h.post(daemon)).status).toBe(409);
    expect(h.spawn).not.toHaveBeenCalled();
  });

  // @covers FR-01.10
  it("keeps dispatched through resume and blocks replay while the transcript is absent", async () => {
    const first = setup("start");
    expect((await first.post(daemon)).status).toBe(200);
    const prior = { ...first.row().assistantSession!, interruptedAt: new Date(clock).toISOString() };
    const resumed = setup("resume", { prior });
    expect((await resumed.post(daemon)).status).toBe(200);
    expect(resumed.write).not.toHaveBeenCalled();
    expect(resumed.row().assistantSession?.initialPrompt).toBe("dispatched");
    const lost = setup("resume", { prior: { ...resumed.row().assistantSession!, interruptedAt: prior.interruptedAt }, transcript: false });
    expect(await (await lost.post(daemon)).json()).toEqual({ error: "assistant_prompt_outcome_unknown" });
    expect(lost.spawn).not.toHaveBeenCalled();
  });

  // @covers FR-01.10
  it("accepts the ordinary shortcut footer after a draft", async () => {
    const h = setup("start", { draft: "❯ " + firstPrompt + "\n──────────\n  ? for shortcuts" });
    expect((await h.post(daemon)).status).toBe(200);
    expect(h.write).toHaveBeenCalledTimes(2);
  });

  // @covers FR-01.10
  it("rejects an old managed resume contract missing explicit null", async () => {
    const h = setup("resume", { reply: { promptSha256: undefined } });
    expect((await h.post(daemon)).status).toBe(409);
    expect(h.spawn).not.toHaveBeenCalled();
  });

  // @covers FR-01.10
  it.each(["duplicate", "throw", "interrupted", "new session", "submit failed"])("stops delivery on %s", async (fault) => {
    const h = setup("start");
    const write = h.write.getMockImplementation()!;
    h.write.mockImplementation((taskId, data, from, done) => {
      if (fault === "throw") throw Error("closed");
      if (data === "\r") return done?.(Error("unknown delivery"));
      write(taskId, data, from, done);
      if (fault === "duplicate") done?.();
      if (fault === "new session") h.store.patch(taskId, { sessionUuid: "different" });
      if (fault === "interrupted") h.store.patch(taskId, { assistantSession: { ...h.row().assistantSession!, interruptedAt: new Date(clock).toISOString() } });
    });
    expect((await h.post(daemon)).status).toBe(409);
    expect(h.write).toHaveBeenCalledTimes(fault === "submit failed" ? 2 : 1);
    expect(h.row().assistantSession?.initialPrompt).toBe("dispatching");
    expect(h.ready).toBe(false);
  });
});

it.each([
  { purpose: "assistant", model: "claude-haiku-5-5" },
  { purpose: "learning", model: "claude-haiku-5-5" },
])("rejects a priced but wrong model/purpose before starting a work task", async ({ purpose, model }) => {
  const record = makeAssistant(ASSISTANT, { budget: { ...budget, learning_model: "claude-haiku-5-5" } });
  const h = harness(fx, {
    state: { ok: true, state: { schemaVersion: 1, assistants: { [ASSISTANT]: record as never } } },
    contract: { kind: "ok", reply: { ok: true, contractVersion: 2, assistantModelsVersion: 1,
      pricedModels: ["claude-sonnet-5-5", "claude-haiku-5-5"] } } as never,
    reply: { kind: "ok", reply: specReply(fx, { modelPurpose: purpose, model }) as never },
  });
  const result = await h.post(daemon);
  expect(result.status).toBe(409);
  expect(await result.json()).toEqual({ error: purpose === "assistant" ? "assistant_model_unverified" : "launch_spec_refused" });
  expect(h.spawn).not.toHaveBeenCalled();
});
