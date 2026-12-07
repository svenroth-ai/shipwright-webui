/*
 * session-view.test.ts — what a task response and the Inbox say about a work
 * session (FR-01.82): running, waiting on a prompt, or nothing.
 */
import { Hono } from "hono";
import { describe, expect, it } from "vitest";

import type { ExternalTask } from "../../core/sdk-sessions-store.js";
import { withLiveSession } from "../_shared/helpers.js";
import { createInboxRouter } from "../inbox/routes.js";
import { workSessionState, workWaitingNotices } from "./session-view.js";

const NOW = Date.parse("2026-12-07T12:00:00Z");
const PROMPT = "Bash command\n\nDo you want to proceed?\n❯ 1. Yes\n  2. No\n\nEsc to cancel · Tab to amend";

const work = (extra: Record<string, unknown> = {}) => ({
  assistant: "ada", requestId: "r1", kind: "iterate", project: "/p", sha256: "x",
  startedAt: "2026-12-07T10:00:00Z", spawnedAt: "2026-12-07T10:00:01Z", owner: { pid: 1, instance: "i" }, ...extra,
});
const task = (extra: Record<string, unknown> = {}): ExternalTask =>
  ({ taskId: "t1", sessionUuid: "s1", title: "Fix it", state: "active", assistantWork: work(), inbox: { pendingToolUseIds: [], dismissedToolUseIds: [] }, ...extra }) as unknown as ExternalTask;

const pty = (shell: string | null, screen = "") => ({
  get: () => (shell === null ? undefined : { shell }),
  peekTerminalText: () => screen,
});

describe("workSessionState", () => {
  // @covers FR-01.82
  it("is running while the terminal runs Claude Code", () => {
    expect(workSessionState(task(), pty("C:/bin/claude.exe"), NOW)).toBe("running");
  });

  // @covers FR-01.82
  it("is waiting_for_you on a permission prompt", () => {
    expect(workSessionState(task(), pty("claude", PROMPT), NOW)).toBe("waiting_for_you");
  });

  // @covers FR-01.82
  it("says nothing once the process ended, also when a plain shell is open since", () => {
    expect(workSessionState(task(), pty(null), NOW)).toBeUndefined();
    expect(workSessionState(task(), pty("powershell.exe", PROMPT), NOW)).toBeUndefined();
  });

  // @covers FR-01.82
  it("says nothing for a done card or an ordinary card", () => {
    expect(workSessionState(task({ state: "done" }), pty("claude"), NOW)).toBeUndefined();
    expect(workSessionState(task({ assistantWork: undefined }), pty("claude"), NOW)).toBeUndefined();
  });

  // @covers FR-01.82
  it("counts a start that is under way as running, and not an old unfinished one", () => {
    const starting = task({ state: "awaiting_external_start", assistantWork: work({ spawnedAt: undefined, startedAt: "2026-12-07T11:59:00Z" }) });
    expect(workSessionState(starting, pty(null), NOW)).toBe("running");
    const stale = task({ state: "awaiting_external_start", assistantWork: work({ spawnedAt: undefined }) });
    expect(workSessionState(stale, pty(null), NOW)).toBeUndefined();
  });

  // @covers FR-01.82
  it("stays running when the screen cannot be read", () => {
    const broken = { get: () => ({ shell: "claude" }), peekTerminalText: () => { throw new Error("mirror"); } };
    expect(workSessionState(task(), broken, NOW)).toBe("running");
  });

  // @covers FR-01.82
  it("is carried by task responses, and left out when there is none", () => {
    expect(withLiveSession(task(), pty("claude")).assistantWorkSession).toBe("running");
    expect("assistantWorkSession" in withLiveSession(task(), pty(null))).toBe(false);
  });
});

describe("the Inbox row of a waiting work session", () => {
  async function inbox(screen: string, extra: unknown[] = []) {
    const manager = pty("claude", screen);
    const app: Hono = createInboxRouter({
      store: { list: () => [task()], persist: async () => undefined } as never,
      watcher: { findByUuid: async () => null } as never,
      ptyManager: manager,
      assistantNotices: () => [...(extra as never[]), ...workWaitingNotices([task()], manager)],
    });
    const body = (await (await app.request("/api/external/inbox")).json()) as { items: { kind: string; noticeKind?: string; resumable?: boolean; assistant?: string }[] };
    return body.items;
  }

  // @covers FR-01.82
  it("lists it once, never as something to resume", async () => {
    expect(await inbox(PROMPT)).toEqual([expect.objectContaining({ kind: "assistant_session", noticeKind: "waiting", resumable: false, assistant: "ada" })]);
  });

  // @covers FR-01.82
  it("lists nothing while the session works", async () => {
    expect(await inbox("Thinking…")).toEqual([]);
  });

  // @covers FR-01.82
  it("adds no second row when the Inbox already lists the task", async () => {
    const picker = "Pick one\n❯ 1. Yes\n\nDo you want to proceed?\nEnter to select · Esc to cancel";
    const items = await inbox(picker);
    expect(items).toHaveLength(1);
    expect(items[0].kind).toBe("terminal_prompt");
  });
});
