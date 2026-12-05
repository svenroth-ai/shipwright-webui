/*
 * liveness.test.ts — is an assistant's session running, waiting for you,
 * not started, or interrupted (assistant-sessions WU 4A2, brief 4b; spike WU
 * S liveness verdicts). Pure assessment, the GET route (real auth chain),
 * the restart sweep and the inbox notices. No process is started.
 */
import { describe, expect, it } from "vitest";
import { DID_NOT_START_MS, screenWaitsForYou } from "./session-run.js";
import { T0, record, started, assess, PERMISSION_PROMPT, TRUST_DIALOG } from "./liveness.fixtures.js";

describe("liveness: the answers", () => {
  // @covers FR-01.10
  it("a session running here is running", () => {
    expect(assess()).toEqual({ liveness: "running" });
  });

  // @covers FR-01.10
  it.each([
    ["a CLI permission prompt", PERMISSION_PROMPT],
    ["the folder-trust dialog", TRUST_DIALOG],
  ])("a session sitting on %s is waiting for you, never running", (_n, screen) => {
    expect(assess({ screen })).toEqual({ liveness: "waiting_for_you" });
  });

  // @covers FR-01.10
  it("an AskUserQuestion menu or ordinary output is not a permission prompt", () => {
    expect(screenWaitsForYou("❯ 1. Red        2. Green\nEnter to select · ↑/↓ to navigate · Esc to cancel")).toBe(false);
    expect(screenWaitsForYou(null)).toBe(false);
    // The model's own prose with the same words, no CLI menu under it:
    expect(screenWaitsForYou("● Do you want to proceed with the second post as well? I can draft it next.")).toBe(false);
  });

  // @covers FR-01.10
  it("model prose above Claude Code's idle input box (a line-leading prompt arrow, no numbered option) is not a permission prompt", () => {
    const idle = ["● Do you want to proceed with the second post as well?", "", "╭──────────────────────╮", "│ ❯                    │", "╰──────────────────────╯", "  ? for shortcuts"].join("\n");
    expect(screenWaitsForYou(idle)).toBe(false);
    expect(screenWaitsForYou(`${idle}\n❯ \n`)).toBe(false);
  });

  // @covers FR-01.10
  it("no transcript within the timeout is 'did not start'; before the timeout it is running", () => {
    expect(assess({ transcriptExists: false, now: T0 + DID_NOT_START_MS })).toEqual({ liveness: "did_not_start" });
    expect(assess({ transcriptExists: false, now: T0 + DID_NOT_START_MS - 1 })).toEqual({ liveness: "running" });
  });

  // WU 4A2 carried to 4A3: a resume reuses the earlier transcript, so existence alone proves nothing.
  // @covers FR-01.10
  it("a resumed session whose transcript was not written since the resume is 'did not start'; written since, it is running", () => {
    const resumed = { ...started, assistantSession: record({ mode: "resume" }) };
    const late = T0 + DID_NOT_START_MS;
    expect(assess({ row: resumed, transcriptExists: true, transcriptMtimeMs: T0 - 60_000, now: late })).toEqual({ liveness: "did_not_start" });
    expect(assess({ row: resumed, transcriptExists: true, transcriptMtimeMs: T0 + 5_000, now: late })).toEqual({ liveness: "running" });
    expect(assess({ row: resumed, transcriptExists: false, transcriptMtimeMs: null, now: late })).toEqual({ liveness: "did_not_start" });
    // Before the timeout an old transcript is still "running"; a first start keeps the existence rule.
    expect(assess({ row: resumed, transcriptExists: true, transcriptMtimeMs: T0 - 60_000, now: late - 1 })).toEqual({ liveness: "running" });
    expect(assess({ transcriptExists: true, transcriptMtimeMs: T0 - 60_000, now: late })).toEqual({ liveness: "running" });
  });

  // @covers FR-01.10
  it("the pty of a started session vanished in this server: interrupted", () => {
    expect(assess({ ptyProgram: undefined })).toEqual({ liveness: "interrupted", reason: "process_exited", recorded: false });
  });

  // @covers FR-01.10
  it("the server that ran it is gone (restart): interrupted; another live server runs it: running elsewhere", () => {
    const other = { ...started, assistantSession: record({ owner: { pid: 4242, instance: "other" } }) };
    expect(assess({ row: other, ptyProgram: undefined, isPidAlive: () => false })).toEqual({ liveness: "interrupted", reason: "owner_gone", recorded: false });
    expect(assess({ row: other, ptyProgram: undefined, isPidAlive: () => true })).toEqual({ liveness: "running_elsewhere" });
  });

  // @covers FR-01.10
  it("a recorded interruption, a done task and a never-started task answer as such; a shell is not a session", () => {
    expect(assess({ row: { ...started, assistantSession: record({ interruptedAt: "x", interruptReason: "owner_gone" }) }, ptyProgram: undefined })).toEqual({ liveness: "interrupted", reason: "owner_gone", recorded: true });
    expect(assess({ row: { ...started, state: "done" } })).toEqual({ liveness: "done" });
    expect(assess({ row: { state: "draft" }, ptyProgram: undefined })).toEqual({ liveness: "not_started" });
    // A Claude Code pty running here outranks an interruption another server's boot pass recorded:
    expect(assess({ row: { ...started, assistantSession: record({ interruptedAt: new Date(T0).toISOString(), interruptReason: "owner_unknown" }) } })).toEqual({ liveness: "running" });
    // A live Claude Code pty with no saved start (a WU 4A1 start whose save failed) is running, not "not started":
    expect(assess({ row: { state: "draft" }, transcriptExists: false, now: T0 + 10 * DID_NOT_START_MS })).toEqual({ liveness: "running" });
    expect(assess({ ptyProgram: "pwsh.exe" }).liveness).toBe("interrupted");
  });
});
