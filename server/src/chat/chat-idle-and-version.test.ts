/*
 * chat-idle-and-version.test.ts — a chat stays open 24 hours, and a newer Claude Code starts without a notice
 * (FR-01.86, iterate-2026-12-22-chat-stays-reachable, R-5 and R-7).
 */
import { describe, expect, it } from "vitest";

import { parseClaudeVersion } from "../core/cli-compat.js";
import { CHAT_VERIFIED_CLI, judgeCliVersion } from "./chat-cli-version.js";
import { DEFAULT_CHAT_IDLE_TIMEOUT_MS } from "./chat-limits.js";
import { ChatManager } from "./chat-manager.js";
import { harness, sendAs } from "./chat-test-deps.js";
import { idleLimitMs } from "./chat-wiring.js";

const info = (raw: string) => ({ raw, parsed: parseClaudeVersion(raw) });

describe("idle limit (R-5)", () => {
  it("is 24 hours by default and the environment variable still overrides it", () => { // @covers FR-01.86
    expect(DEFAULT_CHAT_IDLE_TIMEOUT_MS).toBe(24 * 60 * 60 * 1000);
    expect(idleLimitMs({})).toBe(24 * 60 * 60 * 1000);
    expect(idleLimitMs({ SHIPWRIGHT_CHAT_IDLE_TIMEOUT_MS: "5000" })).toBe(5000);
  });

  it("ends an unwatched chat after 24 hours, not before", async () => { // @covers FR-01.86
    const h = harness();
    h.deps.idleMs = DEFAULT_CHAT_IDLE_TIMEOUT_MS;
    const mgr = new ChatManager(h.deps);
    const att = mgr.attach("t1", () => undefined);
    await mgr.handle("t1", { type: "send", text: "hi" }, att.session);
    att();
    h.state.clock += 24 * 60 * 60 * 1000 - 1;
    await mgr.sweepIdle();
    expect(mgr.isLive("t1")).toBe(true);
    h.state.clock += 1;
    await mgr.sweepIdle();
    expect(mgr.isLive("t1")).toBe(false);
    mgr.killAll();
  });
});

describe("the version notice (R-7)", () => {
  const notices = async (raw: string) => {
    const h = harness();
    h.state.cli = { ok: true, file: "claude", prefix: [], version: info(raw) as never };
    const mgr = new ChatManager(h.deps);
    await sendAs(mgr, "t1", { type: "send", text: "hi" });
    const out = mgr.sessionOf("t1")!.items.flatMap((i) => (i.kind === "notice" ? [{ level: i.level, text: i.text }] : []));
    mgr.killAll();
    return out.filter((n) => n.text.includes("Claude Code"));
  };

  it("tells a newer version from another difference", () => { // @covers FR-01.86
    expect(CHAT_VERIFIED_CLI).toBe("2.1.355");
    expect(judgeCliVersion(info("2.1.355 (Claude Code)")).kind).toBe("ok");
    expect(judgeCliVersion(info("2.1.356 (Claude Code)"))).toMatchObject({ kind: "newer", version: "2.1.356" });
    expect(judgeCliVersion(info("2.1.354 (Claude Code)")).kind).toBe("unverified");
    expect(judgeCliVersion(info("2.1.352 (Claude Code)")).kind).toBe("unsupported");
  });

  it("says nothing for a newer version or the tested one", async () => { // @covers FR-01.86
    expect(await notices("2.1.356 (Claude Code)")).toEqual([]);
    expect(await notices("9.0.0 (Claude Code)")).toEqual([]);
    expect(await notices("2.1.355 (Claude Code)")).toEqual([]);
  });

  it("still refuses a version it cannot read", async () => { // @covers FR-01.86
    const h = harness();
    h.state.cli = { ok: true, file: "claude", prefix: [], version: info("garbage") as never };
    const mgr = new ChatManager(h.deps);
    expect((await sendAs(mgr, "t1", { type: "send", text: "hi" }))?.code).toBe("chat_cli_unsupported");
    mgr.killAll();
  });

  it("keeps the warning for a version that differs otherwise", async () => { // @covers FR-01.86
    expect(await notices("2.1.354 (Claude Code)")).toEqual([{ level: "warn", text: "Claude Code 2.1.354 (Claude Code) has not been verified for chat; some things may not work." }]);
  });
});
