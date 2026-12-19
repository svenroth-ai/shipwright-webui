import { describe, expect, it, vi } from "vitest";

import { commandsOf, launchErrorText, launchRefusalCode, routeLaunchResult, type LaunchResult } from "./launchResult";
import { emptyChatHint, START_WAITING_HINT } from "./taskViewMode";

const terminal = { target: "terminal", task: {}, commands: { powershell: "a", cmd: "b", posix: "c" } } as unknown as LaunchResult;
const chat = { target: "chat", task: {}, started: true } as unknown as LaunchResult;
const view = (v: "chat" | "terminal" | "pending") => ({ view: v, fallBackToTerminal: vi.fn(), showWorkspace: vi.fn(), requestReload: vi.fn() });

describe("routeLaunchResult (E-3)", () => {
  // @covers FR-01.86
  it("a terminal answer in chat view falls back to the terminal and asks the caller to dispatch", () => {
    const v = view("chat");
    expect(routeLaunchResult(terminal, v)).toBe("terminal");
    expect(v.fallBackToTerminal).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.86
  it("a terminal answer in terminal view changes nothing", () => {
    const v = view("terminal");
    expect(routeLaunchResult(terminal, v)).toBe("terminal");
    expect(v.fallBackToTerminal).not.toHaveBeenCalled();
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
});

describe("emptyChatHint (E-16)", () => {
  // @covers FR-01.86
  it("hints at Start only for a never-started task that has a start command", () => {
    const fresh = { state: "draft", launchedAt: undefined, firstJsonlObservedAt: undefined, actionId: "a", description: undefined } as never;
    expect(emptyChatHint(fresh)).toBe(START_WAITING_HINT);
    expect(emptyChatHint({ state: "draft", description: "do it" } as never)).toBe(START_WAITING_HINT);
    expect(emptyChatHint({ state: "draft", actionId: "new-plain" } as never)).toBeUndefined();
    expect(emptyChatHint({ state: "active", actionId: "a" } as never)).toBeUndefined();
    expect(emptyChatHint({ state: "draft", launchedAt: "x", actionId: "a" } as never)).toBeUndefined();
  });
});
