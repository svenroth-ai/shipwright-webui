/*
 * answer-route.test.ts — POST /api/external/tasks/:id/answer (assistant-sessions
 * WU 11). A recording pty manager; a real transcript and the real audit file
 * in a temp folder. Every refusal must leave the pty untouched.
 */
import { createHash } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";

import { ANSWER_AUDIT_FILE } from "./answer-audit.js";
import {
  DAEMON, MENU_SCREEN, PERMISSION_SCREEN, T0, TASK_ID, TOKEN, TRUST_SCREEN, WATCHER,
  answerHarness, askEntry, assistantText, stateWith, toolResult, userEntry, type AnswerHarness, type HarnessOptions,
} from "./answer-route.test-fixtures.js";

const sha = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
let h: AnswerHarness;
const make = (o: HarnessOptions = {}) => (h = answerHarness(o));
afterEach(() => h?.cleanup());

const TEXT = { assistant: WATCHER, turnRef: "a-1", answer: "Yes, publish it." };
const refusedWith = async (res: Response, reason: string) => {
  expect(res.status).toBe(409);
  expect(await res.json()).toMatchObject({ error: "answer_refused", reason });
};

describe("answer route: who may call", () => {
  // @covers FR-01.10
  it("a caller without the daemon token is refused and nothing is written", async () => {
    make();
    const res = await h.post(TEXT, { "content-type": "application/json", origin: "http://localhost:5173", "sec-fetch-site": "same-origin" });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "daemon_token_required" });
    expect(h.writes).toEqual([]);
  });

  // @covers FR-01.10
  it("a wrong daemon token is refused", async () => {
    make();
    const res = await h.post(TEXT, { ...DAEMON, "x-leadwright-daemon-token": "x".repeat(43) });
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe("daemon_token_refused");
    expect(h.writes).toEqual([]);
  });

  // @covers FR-01.10
  it("a task not watched by that assistant is refused, also when another assistant watches it", async () => {
    make({ state: stateWith({ watcher: null }) });
    await refusedWith(await h.post(TEXT), "not_watched");
    h.cleanup();
    make({ state: stateWith({ watcher: "someone-else" }) });
    await refusedWith(await h.post(TEXT), "not_watched");
    expect(h.writes).toEqual([]);
  });

  // @covers FR-01.10
  it("only an active assistant in stage acts answers", async () => {
    make({ state: stateWith({ stage: "watches" }) });
    await refusedWith(await h.post(TEXT), "assistant_not_acting");
    h.cleanup();
    make({ state: stateWith({ status: "inactive" }) });
    await refusedWith(await h.post(TEXT), "assistant_not_active");
    expect(h.writes).toEqual([]);
  });

  // @covers FR-01.10
  it("presence gating: no leadwright.json is 404, a broken one or a broken watch list 503", async () => {
    make({ state: { ok: false, reason: "absent" } });
    expect((await h.post(TEXT)).status).toBe(404);
    h.cleanup();
    make({ state: { ok: false, reason: "invalid", detail: "x" } });
    expect((await h.post(TEXT)).status).toBe(503);
    h.cleanup();
    make({ state: stateWith({ watchedByInvalid: "invalid at /watchedBy" }) });
    const res = await h.post(TEXT);
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "leadwright_state_unusable", reason: "watched_by_invalid" });
    expect(h.writes).toEqual([]);
  });

  // @covers FR-01.10
  it("a malformed request is 400 and names the field", async () => {
    make();
    expect(await (await h.post({ ...TEXT, turnRef: "a b" })).json()).toEqual({ error: "invalid_request", field: "turnRef" });
    expect(await (await h.post({ ...TEXT, assistant: "You!" })).json()).toEqual({ error: "invalid_request", field: "assistant" });
    expect((await h.post("not json")).status).toBe(400);
    expect(h.writes).toEqual([]);
  });
});

describe("answer route: free text", () => {
  // @covers FR-01.10
  it("is sanitised bracketed paste with the origin prefix and exactly one trailing carriage return", async () => {
    make();
    const res = await h.post({ ...TEXT, answer: "Yes\x1b[201~ go\x03 now\r\nsecond\rline\x1b]0;x\x07" });
    expect(res.status).toBe(200);
    expect(h.writes).toHaveLength(1);
    const { data, from } = h.writes[0];
    expect(from).toBe("server");
    const payload = "(from Weekly watcher) Yes[201~ go now\nsecond\nline]0;x";
    expect(data).toBe(`\x1b[200~${payload}\x1b[201~\r`);
    expect(data.match(/\r/g)).toHaveLength(1);
    expect(data.endsWith("\r")).toBe(true);
    expect(data.slice(6, -7)).not.toMatch(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/);
    const body = await res.json();
    expect(body).toEqual({ sent: true, result: "sent", taskId: TASK_ID, assistant: WATCHER, turnRef: "a-1", kind: "text", option: null, writtenHash: sha(payload), landed: null, at: new Date(T0).toISOString() });
  });

  // @covers FR-01.10
  it("an answer that is empty after cleaning, or too long, is refused", async () => {
    make();
    await refusedWith(await h.post({ ...TEXT, answer: "\x1b\x03 \r" }), "empty_answer");
    await refusedWith(await h.post({ ...TEXT, answer: "x".repeat(4_001) }), "too_long");
    expect(h.writes).toEqual([]);
  });

  // @covers FR-01.10
  it("free text is never typed into an open menu", async () => {
    make({ screen: MENU_SCREEN });
    await refusedWith(await h.post(TEXT), "menu_open");
    expect(h.writes).toEqual([]);
  });
});

describe("answer route: the operator and the turn", () => {
  // @covers FR-01.10
  it("the operator typed within the last 30 s: 409 typing, nothing written", async () => {
    make({ lastInputAt: T0 - 29_999 });
    await refusedWith(await h.post(TEXT), "typing");
    expect(h.writes).toEqual([]);
    h.setLastInput(T0 - 30_000);
    expect((await h.post(TEXT)).status).toBe(200);
  });

  // @covers FR-01.10
  it("typing that starts between the first check and the write is caught by the last check", async () => {
    make({ duringLookup: (x) => x.setLastInput(T0) });
    await refusedWith(await h.post(TEXT), "typing");
    expect(h.writes).toEqual([]);
  });

  // @covers FR-01.10
  it("a turnRef that no longer matches the transcript: 409 turn-moved", async () => {
    make();
    await refusedWith(await h.post({ ...TEXT, turnRef: "u-1" }), "turn_moved");
    expect(h.writes).toEqual([]);
  });

  // @covers FR-01.10
  it("a turn that moves after the first checks is caught by the last check", async () => {
    make({ duringLookup: (x) => x.appendTranscript(userEntry("u-2", "operator wrote this")) });
    await refusedWith(await h.post(TEXT), "turn_moved");
    expect(h.writes).toEqual([]);
  });

  // @covers FR-01.10
  it("no Claude Code terminal here, a shell terminal, or no transcript: refused", async () => {
    make({ ptyProgram: null });
    await refusedWith(await h.post(TEXT), "no_session");
    h.cleanup();
    make({ ptyProgram: "/bin/bash" });
    await refusedWith(await h.post(TEXT), "no_session");
    h.cleanup();
    make({ transcript: null });
    await refusedWith(await h.post(TEXT), "no_transcript");
    expect(h.writes).toEqual([]);
  });

  // @covers FR-01.10
  it("a task that is done is refused", async () => {
    make({ task: { state: "done" } });
    await refusedWith(await h.post(TEXT), "task_done");
  });
});

describe("answer route: menus and prompts (spike WU S)", () => {
  const ASK = [userEntry("u-1"), askEntry("a-2", "toolu_01")];

  // @covers FR-01.10
  it("an open single-question menu and an answer equal to option 2: exactly the one byte '2' is written and hashed", async () => {
    make({ transcript: ASK, screen: MENU_SCREEN, onLandPoll: () => [toolResult("u-3", "toolu_01")] });
    const res = await h.post({ assistant: WATCHER, turnRef: "toolu_01", answer: "Green" });
    expect(res.status).toBe(200);
    expect(h.writes).toEqual([{ data: "2", from: "server" }]);
    expect(await res.json()).toMatchObject({ kind: "menu", option: 2, writtenHash: sha("2"), landed: true });
  });

  // @covers FR-01.10
  it("the entry uuid of the pending question is accepted as turnRef too", async () => {
    make({ transcript: ASK, screen: MENU_SCREEN });
    const res = await h.post({ assistant: WATCHER, turnRef: "a-2", answer: "Red" });
    expect(res.status).toBe(200);
    expect(h.writes).toEqual([{ data: "1", from: "server" }]);
  });

  // @covers FR-01.10
  it("a menu answer whose tool_result never appears is reported landed false, audited, and never retried", async () => {
    make({ transcript: ASK, screen: MENU_SCREEN });
    const res = await h.post({ assistant: WATCHER, turnRef: "toolu_01", answer: "Blue" });
    expect(res.status).toBe(200);
    expect((await res.json()).landed).toBe(false);
    expect(h.writes).toHaveLength(1);
    expect(h.audit.read().filter((r) => r.event === "landed")).toEqual([expect.objectContaining({ landed: false, turnRef: "toolu_01" })]);
  });

  // @covers FR-01.10
  it("an answer that is not an option stays out: 409", async () => {
    make({ transcript: ASK, screen: MENU_SCREEN });
    await refusedWith(await h.post({ assistant: WATCHER, turnRef: "toolu_01", answer: "Purple" }), "not_an_option");
    await refusedWith(await h.post({ assistant: WATCHER, turnRef: "toolu_01", answer: "2" }), "not_an_option");
    expect(h.writes).toEqual([]);
  });

  // @covers FR-01.10
  it("a permission prompt, the trust dialog, a multi-question or a multiSelect menu: 409, nothing written", async () => {
    make({ screen: PERMISSION_SCREEN });
    await refusedWith(await h.post(TEXT), "permission_prompt");
    h.cleanup();
    make({ screen: TRUST_SCREEN });
    await refusedWith(await h.post(TEXT), "trust_dialog");
    h.cleanup();
    const two = [{ question: "a", multiSelect: false, options: [{ label: "Red" }] }, { question: "b", multiSelect: false, options: [{ label: "Small" }] }];
    make({ transcript: [askEntry("a-2", "toolu_02", two)], screen: MENU_SCREEN });
    await refusedWith(await h.post({ assistant: WATCHER, turnRef: "toolu_02", answer: "Red" }), "multi_question");
    h.cleanup();
    make({ transcript: [askEntry("a-2", "toolu_03", [{ question: "a", multiSelect: true, options: [{ label: "Red" }] }])], screen: MENU_SCREEN });
    await refusedWith(await h.post({ assistant: WATCHER, turnRef: "toolu_03", answer: "Red" }), "multi_select");
    expect(h.writes).toEqual([]);
  });

  // @covers FR-01.10
  it("a pending question that is not on screen, or a screen that cannot be read: refused", async () => {
    make({ transcript: ASK, screen: "working…" });
    await refusedWith(await h.post({ assistant: WATCHER, turnRef: "toolu_01", answer: "Green" }), "menu_not_on_screen");
    h.setScreen(null);
    await refusedWith(await h.post({ assistant: WATCHER, turnRef: "toolu_01", answer: "Green" }), "screen_unavailable");
    expect(h.writes).toEqual([]);
  });
});

describe("answer route: its own brakes", () => {
  // @covers FR-01.10
  it("a second answer with the same turnRef is refused even when the daemon asks", async () => {
    make();
    expect((await h.post(TEXT)).status).toBe(200);
    await refusedWith(await h.post(TEXT), "already_answered");
    expect(h.writes).toHaveLength(1);
  });

  // @covers FR-01.10
  it("a fourth answer to one session within an hour is refused; after the hour it goes", async () => {
    make();
    for (const ref of ["a-1", "a-2", "a-3"]) {
      h.appendTranscript(assistantText(ref));
      expect((await h.post({ ...TEXT, turnRef: ref })).status).toBe(200);
      h.advance(60_000);
    }
    h.appendTranscript(assistantText("a-4"));
    await refusedWith(await h.post({ ...TEXT, turnRef: "a-4" }), "session_hourly_limit");
    expect(h.writes).toHaveLength(3);
    h.advance(60 * 60_000);
    expect((await h.post({ ...TEXT, turnRef: "a-4" })).status).toBe(200);
  });

  // @covers FR-01.10
  it("an audit that cannot be written sends nothing", async () => {
    make({ audit: { read: () => [], append: () => { throw Object.assign(new Error("EACCES"), { code: "EACCES" }); } } });
    const res = await h.post(TEXT);
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "answer_audit_unavailable" });
    expect(h.writes).toEqual([]);
  });

  // @covers FR-01.10
  it("every send is audited with turnRef and writtenHash before the write", async () => {
    make();
    const body = await (await h.post(TEXT)).json();
    const sent = h.audit.read();
    expect(sent).toEqual([expect.objectContaining({ event: "sent", taskId: TASK_ID, assistant: WATCHER, turnRef: "a-1", kind: "text", writtenHash: body.writtenHash, preview: "Yes, publish it." })]);
    expect(ANSWER_AUDIT_FILE).toBe("assistant-answer-audit.jsonl");
    expect(TOKEN).not.toBe(""); // the token never reaches the audit
    expect(JSON.stringify(sent)).not.toContain(TOKEN);
  });
});

describe("GET .../answers: the Mission activity lines", () => {
  // @covers FR-01.10
  it("lists each sent answer once, with landed for a menu", async () => {
    make({ transcript: [userEntry("u-1"), askEntry("a-2", "toolu_01")], screen: MENU_SCREEN, onLandPoll: () => [toolResult("u-3", "toolu_01")] });
    await h.post({ assistant: WATCHER, turnRef: "toolu_01", answer: "Green" });
    const res = await h.lines();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ answers: [{ at: new Date(T0).toISOString(), assistant: WATCHER, kind: "menu", option: 2, label: "Green", preview: null, writtenHash: sha("2"), landed: true }] });
  });

  // @covers FR-01.10
  it("without leadwright.json a normal WebUI user gets an empty list", async () => {
    make({ state: { ok: false, reason: "absent" } });
    expect(await (await h.lines()).json()).toEqual({ answers: [] });
  });
});
