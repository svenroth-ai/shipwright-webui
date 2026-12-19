/*
 * route-races.test.ts — what changes while a start is under way, and what a
 * second server or a failed tool leaves behind (FR-01.82).
 */
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { installChatRuntime } from "../../chat/chat-registry.js";
import { createLedger } from "./ledger.js";
import { arrange, fixture, harness, TRIAGE_ID, writeCampaign, writeCard, type Fixture } from "./work.test-fixtures.js";

const failing = vi.hoisted(() => ({ afterStatusWrite: false }));
vi.mock("../../core/campaign-write.js", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../core/campaign-write.js")>();
  return {
    ...real,
    setCampaignStatus: (...args: Parameters<typeof real.setCampaignStatus>) => {
      real.setCampaignStatus(...args);
      if (failing.afterStatusWrite) {
        failing.afterStatusWrite = false;
        throw new Error("failed after writing");
      }
    },
  };
});

let fx: Fixture;
beforeEach(() => {
  fx = fixture();
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "info").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  fx.cleanup();
});

describe("what changes while a start waits", () => {
  const changes: [string, () => void, string][] = [
    ["the assistant is switched to watching", () => void arrange(fx, { kind: "campaign", stage: "watches" }), "not_approved"],
    ["the assistant is switched off", () => void arrange(fx, { kind: "campaign", status: "inactive" }), "assistant_inactive"],
    ["the project is taken off the start list", () => void arrange(fx, { kind: "campaign", startProjects: [fx.other] }), "project_not_allowed"],
  ];
  // @covers FR-01.82
  it.each(changes)("starts nothing when %s in the meantime", async (_name, change, error) => {
    const md = writeCampaign(fx.project, "draft");
    const h = await harness(fx, { campaignLock: async () => { change(); return async () => undefined; } });
    expect((await h.post(arrange(fx, { kind: "campaign" }))).json.error).toBe(error);
    expect(h.spawn).not.toHaveBeenCalled();
    expect(h.store.list()).toHaveLength(0);
    expect(readFileSync(md, "utf8")).toContain("status: draft");
    expect(createLedger(fx.data).entries()).toHaveLength(0);
  });

  // @covers FR-01.82
  it("starts nothing when the ledger lock was lost", async () => {
    const ledger = createLedger(fx.data);
    const h = await harness(fx, { ledger: { ...ledger, lockLost: () => true } });
    expect((await h.post(arrange(fx))).json.error).toBe("start_failed");
    expect(h.spawn).not.toHaveBeenCalled();
  });

  // @covers FR-01.82
  it.each(["Demo", "demo."])("refuses a campaign named %s for the folder 'demo'", async (alias) => {
    writeCampaign(fx.project, "active", "demo");
    const h = await harness(fx);
    expect((await h.post(arrange(fx, { kind: "campaign", campaign: alias }))).json.error).toBe("campaign_unavailable");
    expect(h.spawn).not.toHaveBeenCalled();
  });

  // @covers FR-01.82
  it("takes back a campaign activation that failed after writing", async () => {
    const md = writeCampaign(fx.project, "draft");
    const h = await harness(fx);
    failing.afterStatusWrite = true;
    expect((await h.post(arrange(fx, { kind: "campaign" }))).json.error).toBe("start_failed");
    expect(readFileSync(md, "utf8")).toContain("status: draft");
    expect(h.spawn).not.toHaveBeenCalled();
  });

  // @covers FR-01.82
  it("refuses a campaign whose state is not draft or active", async () => {
    writeCampaign(fx.project, "paused-by-hand");
    const h = await harness(fx);
    expect((await h.post(arrange(fx, { kind: "campaign" }))).json.error).toBe("campaign_unavailable");
  });
});

describe("never a second session", () => {
  // @covers FR-01.82
  it("for a request that got another approval item", async () => {
    const h = await harness(fx);
    expect((await h.post(arrange(fx, { item: {} }))).json.started).toBe(true);
    h.ptys.clear();
    expect((await h.post(arrange(fx, { item: { id: "item-2" } }))).json.error).toBe("idempotency_conflict");
    expect(h.spawn).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.82
  it("when a process of a failed start cannot be ended", async () => {
    const h = await harness(fx);
    h.spawn.mockImplementationOnce((taskId: string, opts: { claude?: { program: string } }) => {
      h.ptys.set(taskId, { shell: opts.claude!.program });
      throw new Error("late failure");
    });
    h.kill.mockImplementationOnce(() => { throw new Error("cannot kill"); });
    const body = arrange(fx);
    expect((await h.post(body)).json.error).toBe("start_failed");
    expect(h.store.list()).toHaveLength(1);
    expect(createLedger(fx.data).entries()).toHaveLength(1);
    h.ptys.clear();
    expect((await h.post(body)).json.error).toBe("start_failed");
    expect(h.spawn).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.82
  it("for a triage card whose promotion failed, also after its task is Done", async () => {
    writeCard(fx.project);
    const h = await harness(fx);
    h.promote.mockRejectedValueOnce(new Error("tool broke"));
    const first = await h.post(arrange(fx, { kind: "fix" }));
    h.store.patch(first.json.taskId!, { state: "done" });
    h.ptys.clear();
    expect((await h.post(arrange(fx, { kind: "fix", requestId: "req-2" }))).json.error).toBe("triage_unavailable");
    expect(h.store.get(first.json.taskId!)?.fixNowForTriageId).toBe(TRIAGE_ID);
  });

  // @covers FR-01.82
  it("and another server's slot does not stay taken forever", async () => {
    const old = new Date(Date.now() - 49 * 60 * 60 * 1000).toISOString();
    const entry = { assistant: "planner", project: fx.project, sha256: "0".repeat(64), at: old, owner: { pid: 4242, instance: "other" } };
    createLedger(fx.data).put({ ...entry, key: "k1", requestId: "x", taskId: "t1", state: "started" });
    createLedger(fx.data).put({ ...entry, key: "k2", requestId: "y", taskId: "t2", state: "reserved", at: new Date(Date.now() - 10 * 60 * 1000).toISOString() });
    const h = await harness(fx, { pidAlive: () => true });
    expect((await h.post(arrange(fx))).json.started).toBe(true);
  });
});

describe("a card with a chat", () => {
  // @covers FR-01.86
  it("is refused without a spawn (the published contract keeps start_failed; the one-writer rule holds)", async () => {
    const h = await harness(fx);
    installChatRuntime({ isLive: () => true, endTask: () => undefined });
    try {
      expect((await h.post(arrange(fx))).json.error).toBe("start_failed");
    } finally {
      installChatRuntime(null);
    }
    expect(h.spawn).not.toHaveBeenCalled();
  });
});

describe("the home folder", () => {
  // @covers FR-01.82
  it("is protected from a project above it that overlaps nothing else", async () => {
    const home = path.join(fx.other, "deep", "home");
    mkdirSync(home, { recursive: true });
    const h = await harness(fx, { homeDir: home, protectedDirs: [] });
    expect((await h.post(arrange(fx, { project: fx.other }))).json.error).toBe("project_not_allowed");
    expect(h.spawn).not.toHaveBeenCalled();
  });
});
