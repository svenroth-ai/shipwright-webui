/*
 * chat-server-start.test.ts - the first message sent by the server (FR-01.86, unit 3, E-6, E-8, E-12, E-22).
 */
import { describe, expect, it } from "vitest";

import { initLine } from "./chat-fake-child.js";
import { ChatManager } from "./chat-manager.js";
import { harness } from "./chat-test-deps.js";
import { ChatRefusal } from "./chat-types.js";

const TEXT = "/shipwright-iterate --autonomous Fix the label";
const userTexts = (h: ReturnType<typeof harness>): unknown[] => h.children.flatMap((c) => c.sent.filter((m) => m.type === "user").map((m) => (m.message as { content: string }).content));

// @covers FR-01.86
describe("startFromServer sends the start text into a fresh conversation (E-6)", () => {
  it("spawns one child, marks the task launched and writes the text as the first user message", async () => {
    const h = harness();
    const mgr = new ChatManager(h.deps);
    expect(await mgr.startFromServer("t1", TEXT)).toEqual({ started: true });
    expect(h.children).toHaveLength(1);
    expect(h.launched).toEqual(["t1"]);
    expect(userTexts(h)).toEqual([TEXT]);
    const items = mgr.sessionOf("t1")!.snapshot();
    expect(items.type === "snapshot" && items.items.filter((i) => i.kind === "user").map((i) => (i as { clientId?: string }).clientId)).toEqual(["start-11111111-2222-4333-8444-555555555555"]);
  });

  it("twice, or from two callers at once, sends it once", async () => {
    const h = harness();
    const mgr = new ChatManager(h.deps);
    const results = await Promise.all([mgr.startFromServer("t1", TEXT), mgr.startFromServer("t1", TEXT)]);
    expect(results.filter((r) => r.started)).toHaveLength(1);
    await mgr.startFromServer("t1", TEXT);
    expect(h.children).toHaveLength(1);
    expect(userTexts(h)).toEqual([TEXT]);
  });

  it("our own live chat is never mistaken for another writer: a second start while the session file keeps changing answers started false (review round 2)", async () => {
    const h = harness();
    const mgr = new ChatManager(h.deps);
    mgr.attach("t1", () => undefined);
    expect(await mgr.startFromServer("t1", TEXT)).toEqual({ started: true });
    h.children[0]!.line(initLine());
    h.state.sessionMtime = h.state.clock - 500; // the real CLI wrote its session file a moment ago, and keeps writing during the turn
    expect(await mgr.startFromServer("t1", TEXT)).toEqual({ started: false });
    expect(await mgr.startFromServer("t1", undefined)).toEqual({ started: false });
    expect(h.children).toHaveLength(1);
    expect(userTexts(h)).toEqual([TEXT]);
  });

  it("a fork child without its own session file resumes the parent's history, so no start text is written into it (review round 3)", async () => {
    const h = harness();
    h.tasks.set("t1", { ...h.tasks.get("t1")!, parentSessionUuid: "99999999-2222-4333-8444-555555555555" });
    const mgr = new ChatManager(h.deps);
    expect(await mgr.startFromServer("t1", TEXT)).toEqual({ started: false });
    expect(userTexts(h)).toEqual([]);
    expect(h.children).toHaveLength(0); // decided before the spawn: nothing started, so nothing runs
    expect(h.launched).toEqual([]);
  });

  it("a start while the chat is being closed is refused, not answered as nothing started", async () => {
    const h = harness();
    const mgr = new ChatManager(h.deps);
    mgr.attach("t1", () => undefined);
    expect(await mgr.startFromServer("t1", TEXT)).toEqual({ started: true });
    h.children[0]!.kill = () => true; // a child that takes its time to die
    mgr.endTask("t1", "stopped"); // the child is killed but has not exited yet
    await expect(mgr.startFromServer("t1", TEXT)).rejects.toMatchObject({ code: "session_ended" });
    expect(h.children).toHaveLength(1);
  });

  it("an existing session file means no process and no message (started false)", async () => {
    const h = harness();
    h.state.sessionMtime = h.state.clock - 10 * 60_000; // an old session
    const mgr = new ChatManager(h.deps);
    expect(await mgr.startFromServer("t1", TEXT)).toEqual({ started: false });
    expect(h.children).toHaveLength(0);
  });

  it("no text: the checks run (a refusal is reported) but nothing starts", async () => {
    const h = harness();
    const mgr = new ChatManager(h.deps);
    expect(await mgr.startFromServer("t1", undefined)).toEqual({ started: false });
    expect(h.children).toHaveLength(0);
    h.state.trusted = false;
    await expect(mgr.startFromServer("t1", undefined)).rejects.toMatchObject({ code: "folder_not_trusted" });
  });

  it("a live chat, or one that already has a user message, gets nothing", async () => {
    const h = harness();
    const mgr = new ChatManager(h.deps);
    mgr.attach("t1", () => undefined);
    const session = mgr.sessionOf("t1")!;
    await mgr.handle("t1", { type: "send", text: "typed first" }, session);
    expect(await mgr.startFromServer("t1", TEXT)).toEqual({ started: false });
    expect(userTexts(h)).toEqual(["typed first"]);
  });

  it("starting again after the process ended sends nothing (E-22)", async () => {
    const h = harness();
    const mgr = new ChatManager(h.deps);
    mgr.attach("t1", () => undefined);
    await mgr.startFromServer("t1", TEXT);
    h.children[0]!.line(initLine());
    h.children[0]!.emitExit(0);
    h.state.sessionMtime = h.state.clock - 10 * 60_000; // Claude wrote its file meanwhile
    expect(await mgr.startFromServer("t1", TEXT)).toEqual({ started: false });
    expect(userTexts(h)).toEqual([TEXT]);
  });

  it("refuses: a terminal exists, the folder is not trusted, the text is over the limit - and spawns nothing", async () => {
    const h = harness();
    const mgr = new ChatManager(h.deps);
    h.pty.has.add("t1");
    await expect(mgr.startFromServer("t1", TEXT)).rejects.toMatchObject({ code: "terminal_session_running" });
    h.pty.has.clear();
    h.state.trusted = false;
    await expect(mgr.startFromServer("t1", TEXT)).rejects.toMatchObject({ code: "folder_not_trusted" });
    h.state.trusted = true;
    await expect(mgr.startFromServer("t1", "x".repeat(100_001))).rejects.toBeInstanceOf(ChatRefusal);
    expect(h.children).toHaveLength(0);
    expect(mgr.sessionOf("t1")).toBeUndefined(); // the refusal left no empty registry entry behind (review round 2)
  });

  it("a write that fails after the spawn ends the chat and answers process_ended, leaving no child (E-8)", async () => {
    const h = harness();
    const mgr = new ChatManager(h.deps);
    const original = h.deps.spawn;
    h.deps.spawn = ((...a: Parameters<typeof original>) => {
      const child = original(...a);
      child.stdin.destroy(); // the pipe is gone the moment the child exists
      return child;
    }) as typeof original;
    await expect(mgr.startFromServer("t1", TEXT)).rejects.toMatchObject({ code: "process_ended" });
    expect(mgr.isLive("t1")).toBe(false);
  });
});

// @covers FR-01.86
describe("the mode of a server-started chat (E-12)", () => {
  const modeOf = (calls: { argv: string[] }[]): string | undefined => { const a = calls[0]!.argv; return a[a.indexOf("--permission-mode") + 1]; };

  it("is the Settings default when the message field chose none, else the chosen one, else default", async () => {
    const a = harness();
    a.deps.chatDefaultMode = async () => "plan";
    await new ChatManager(a.deps).startFromServer("t1", TEXT);
    expect(modeOf(a.calls)).toBe("plan");

    const b = harness();
    b.deps.chatDefaultMode = async () => "plan";
    const mb = new ChatManager(b.deps);
    mb.attach("t1", () => undefined);
    await mb.handle("t1", { type: "set_mode", mode: "acceptEdits" }, mb.sessionOf("t1")!);
    await mb.startFromServer("t1", TEXT);
    expect(modeOf(b.calls)).toBe("acceptEdits");

    const c = harness();
    await new ChatManager(c.deps).startFromServer("t1", TEXT);
    expect(modeOf(c.calls)).toBe("default");
  });

  it("a stored skip-all value or garbage never reaches the argv: the chat starts in default (security)", async () => {
    for (const stored of ["bypassPermissions", "garbage", "--dangerously-skip-permissions", ""]) {
      const h = harness();
      h.deps.chatDefaultMode = async () => stored;
      await new ChatManager(h.deps).startFromServer("t1", TEXT);
      expect(modeOf(h.calls)).toBe("default");
      expect(h.calls[0]!.argv).not.toContain("bypassPermissions");
    }
  });
});

// @covers FR-01.86
describe("a start text whose write fails stays retryable (review item 4)", () => {
  it("the first write fails, the retry delivers the text exactly once", async () => {
    const h = harness();
    const mgr = new ChatManager(h.deps);
    mgr.attach("t1", () => undefined);
    const original = h.deps.spawn;
    let first = true;
    h.deps.spawn = ((...a: Parameters<typeof original>) => {
      const child = original(...a);
      if (first) { first = false; child.stdin.destroy(); }
      return child;
    }) as typeof original;
    await expect(mgr.startFromServer("t1", TEXT)).rejects.toMatchObject({ code: "process_ended" });
    expect(mgr.sessionOf("t1")?.hasUserMessage ?? false).toBe(false);
    expect(await mgr.startFromServer("t1", TEXT)).toEqual({ started: true });
    expect(userTexts(h)).toEqual([TEXT]);
  });
});
