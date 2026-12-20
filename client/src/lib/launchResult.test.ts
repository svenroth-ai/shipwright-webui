import { describe, expect, it, vi } from "vitest";

import { commandsOf, launchErrorText, launchRefusalCode, routeLaunchResult, type LaunchResult } from "./launchResult";
import { emptyChatHint, NEUTRAL_EMPTY_HINT, START_WAITING_HINT } from "./taskViewMode";

const terminal = { target: "terminal", task: {}, commands: { powershell: "a", cmd: "b", posix: "c" } } as unknown as LaunchResult;
const chat = { target: "chat", task: {}, started: true } as unknown as LaunchResult;
const view = (v: "chat" | "terminal" | "pending") => ({ view: v, showWorkspace: vi.fn(), requestReload: vi.fn(), refreshTask: vi.fn() });

describe("routeLaunchResult (E-3)", () => {
  // @covers FR-01.86
  it("a terminal answer in chat view re-reads the task and dispatches nothing (no client-only fallback)", () => {
    const v = view("chat");
    expect(routeLaunchResult(terminal, v)).toBe("reload");
    expect(v.refreshTask).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.86
  it("a terminal answer in terminal view changes nothing", () => {
    const v = view("terminal");
    expect(routeLaunchResult(terminal, v)).toBe("terminal");
    expect(v.refreshTask).not.toHaveBeenCalled();
  });

  // @covers FR-01.86
  it("a chat answer in chat view shows the workspace and dispatches nothing", () => {
    const v = view("chat");
    expect(routeLaunchResult(chat, v)).toBe("chat");
    expect(v.showWorkspace).toHaveBeenCalledTimes(1);
    expect(commandsOf(chat as never)).toBeNull();
  });

  // @covers FR-01.86
  it("a chat answer in terminal view asks for a reload and shows nothing", () => {
    const v = view("terminal");
    expect(routeLaunchResult(chat, v)).toBe("reload");
    expect(v.requestReload).toHaveBeenCalledTimes(1);
    expect(v.showWorkspace).not.toHaveBeenCalled();
  });
});

describe("launch refusals in words", () => {
  // @covers FR-01.86
  it("reads the refusal code out of the failed request message and uses the chat's text for it", () => {
    const err = new Error('HTTP 409 /api/external/tasks/t/launch: {"error":"folder_not_trusted"}');
    expect(launchRefusalCode(err)).toBe("folder_not_trusted");
    expect(launchErrorText(err)).toContain("trust");
    expect(launchErrorText(new Error("boom"))).toBe("boom");
    expect(launchRefusalCode(new Error('{"error":"something_else"}'))).toBeNull();
  });

  // @covers FR-01.86
  it("too_many_chats shows the server's detail with the count; without a detail the fixed text", () => {
    const detail = "2 chats are working and the limit is 2. Wait for one to finish or stop one, then try again.";
    const err = new Error(`HTTP 409 /api/external/tasks/t/launch: ${JSON.stringify({ error: "too_many_chats", detail })}`);
    expect(launchRefusalCode(err)).toBe("too_many_chats");
    expect(launchErrorText(err)).toBe(detail);
    expect(launchErrorText(new Error('HTTP 409 x: {"error":"too_many_chats"}'))).toMatch(/Too many chats are working at once/);
    expect(launchErrorText(new Error('HTTP 409 x: {"error":"folder_not_trusted","detail":"leave me out"}'))).not.toContain("leave me out");
  });
});

describe("emptyChatHint (E-16)", () => {
  // @covers FR-01.86
  it("invites Start only for a never-started task whose action carries a start command; otherwise the neutral line", () => {
    expect(emptyChatHint({ state: "draft", actionId: "new-iterate" } as never)).toBe(START_WAITING_HINT);
    expect(emptyChatHint({ state: "draft", actionId: "new-plain" } as never)).toBe(NEUTRAL_EMPTY_HINT);
    expect(emptyChatHint({ state: "draft", actionId: "new-plain", description: "do it" } as never)).toBe(START_WAITING_HINT); // the server sends the description
    expect(emptyChatHint({ state: "draft", actionId: "new-plain", description: "  " } as never)).toBe(NEUTRAL_EMPTY_HINT);
    expect(emptyChatHint({ state: "draft" } as never)).toBe(NEUTRAL_EMPTY_HINT); // no action: the server sends nothing
    expect(emptyChatHint({ state: "draft", description: "do it" } as never)).toBe(NEUTRAL_EMPTY_HINT);
    expect(emptyChatHint({ state: "active", actionId: "a" } as never)).toBeUndefined();
    expect(emptyChatHint({ state: "draft", launchedAt: "x", actionId: "a" } as never)).toBeUndefined();
  });

  // @covers FR-01.86
  it("after a Start that sent nothing the empty chat no longer says Press Start", () => {
    expect(emptyChatHint({ state: "draft", actionId: "new-iterate" } as never, true)).toBe(NEUTRAL_EMPTY_HINT);
  });

  // @covers FR-01.86
  it("a chat answer with started false marks nothing sent; started true does not", () => {
    const v = { ...view("chat"), markNothingSent: vi.fn() };
    routeLaunchResult({ target: "chat", task: {}, started: false } as unknown as LaunchResult, v);
    expect(v.markNothingSent).toHaveBeenCalledTimes(1);
    routeLaunchResult(chat, v);
    expect(v.markNothingSent).toHaveBeenCalledTimes(1);
  });
});

describe("a launch that made the task a terminal task (R-17)", () => {
  // @covers FR-01.86
  it("a terminal answer carrying view terminal is adopted and the caller dispatches", () => {
    const v = { ...view("chat"), adoptTask: vi.fn() };
    const answer = { ...terminal, task: { view: "terminal" } } as unknown as LaunchResult;
    expect(routeLaunchResult(answer, v)).toBe("terminal");
    expect(v.adoptTask).toHaveBeenCalledWith({ view: "terminal" });
    expect(v.requestReload).not.toHaveBeenCalled();
  });

  // @covers FR-01.86
  it("a terminal answer for a task that is still shown as a chat raises the visible notice, never a silent return", () => {
    const v = { ...view("chat"), adoptTask: vi.fn() };
    expect(routeLaunchResult(terminal, v)).toBe("reload");
    expect(v.requestReload).toHaveBeenCalledTimes(1);
    expect(v.adoptTask).not.toHaveBeenCalled();
  });

  // @covers FR-01.86
  it("a refusal of the launch by the handover has a plain text", () => {
    const err = new Error('HTTP 409 /launch: {"error":"view_switch_needs_confirm"}');
    expect(launchErrorText(err)).toContain("still running");
  });
});
