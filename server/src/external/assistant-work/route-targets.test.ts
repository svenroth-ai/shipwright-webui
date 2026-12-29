/*
 * route-targets.test.ts — the folder, the campaign and the triage card a work
 * start points at (FR-01.82).
 */
import { mkdirSync, readFileSync, symlinkSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { arrange, assistantRecord, fixture, harness, TRIAGE_ID, writeCampaign, writeCard, type Fixture, type Scenario } from "./work.test-fixtures.js";
import { cardNeedsOperator } from "./targets.js";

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

describe("the project folder", () => {
  const folders: [string, (f: Fixture) => Scenario][] = [
    ["is not on the start list", (f) => ({ startProjects: [f.other] })],
    ["differs from the listed one by a trailing separator", (f) => ({ startProjects: [f.project + path.sep] })],
    ["is not a registered project", (f) => { const p = path.join(f.root, "unregistered"); mkdirSync(p); return { project: p }; }],
    ["is relative", () => ({ project: "project" })],
    ["is a network share", () => ({ project: "\\\\server\\share\\p" })],
    ["is the home folder", (f) => ({ project: f.home })],
    ["lies above the home folder", (f) => ({ project: f.root })],
    ["is the leads folder", (f) => ({ project: f.leads })],
    ["is this program's data folder", (f) => ({ project: f.data })],
    ["is the assistant's write folder", (f) => ({ writeRoots: [f.project] })],
    ["holds a write folder of the assistant", (f) => ({ writeRoots: [path.join(f.project, "docs")] })],
    ["lies in a write folder of the assistant", (f) => ({ writeRoots: [f.root] })],
    ["is fine but another assistant may write into the leads folder", (f) => ({ extraAssistants: { writer: assistantRecord({ writeRoots: [f.leads] }) } })],
    ["can be written as a whole by another assistant", (f) => ({ extraAssistants: { writer: assistantRecord({ writeRoots: [f.project] }) } })],
    ["has a settings folder another assistant may write", (f) => ({ extraAssistants: { writer: assistantRecord({ writeRoots: [path.join(f.project, ".claude")] }) } })],
    ["has a settings folder reachable through a link of another assistant", (f) => { const link = path.join(f.root, "j"); symlinkSync(f.project, link, "junction"); return { extraAssistants: { writer: assistantRecord({ writeRoots: [path.join(link, ".claude")] }) } }; }],
  ];
  // @covers FR-01.82
  it.each(folders)("is refused when it %s", async (_name, scenario) => {
    const h = await harness(fx);
    const res = await h.post(arrange(fx, scenario(fx)));
    expect(res.json.error).toBe("project_not_allowed");
    expect(h.spawn).not.toHaveBeenCalled();
    expect(h.store.list()).toHaveLength(0);
  });

  // @covers FR-01.82
  it("is refused when the listed path is a link to another folder", async () => {
    const link = path.join(fx.root, "link");
    symlinkSync(fx.project, link, "junction");
    const h = await harness(fx, { projects: () => [{ id: "p", path: link }] });
    expect((await h.post(arrange(fx, { project: link }))).json.error).toBe("project_not_allowed");
    expect(h.spawn).not.toHaveBeenCalled();
  });

  // @covers FR-01.82
  it("stays startable when another assistant writes only a subfolder of it", async () => {
    const h = await harness(fx);
    const res = await h.post(arrange(fx, { extraAssistants: { writer: assistantRecord({ writeRoots: [path.join(fx.project, "docs")] }) } }));
    expect(res.json.started).toBe(true);
  });

  // @covers FR-01.82
  it("must be trusted by Claude Code", async () => {
    const h = await harness(fx, { folderTrust: () => ({ trusted: false, reason: "no" }) });
    expect((await h.post(arrange(fx))).json.error).toBe("folder_untrusted");
    expect(h.spawn).not.toHaveBeenCalled();
  });
});

describe("a campaign start", () => {
  // @covers FR-01.82
  it("activates a draft campaign, then starts its command", async () => {
    const md = writeCampaign(fx.project, "draft");
    const h = await harness(fx);
    const body = arrange(fx, { kind: "campaign" });
    expect((await h.post(body)).json.started).toBe(true);
    expect(readFileSync(md, "utf8")).toContain("status: active");
    expect(h.campaignRelease).toHaveBeenCalled();
  });

  const unavailable: [string, () => void][] = [
    ["does not exist", () => undefined],
    ["is complete", () => void writeCampaign(fx.project, "complete")],
  ];
  // @covers FR-01.82
  it.each(unavailable)("is refused when the campaign %s", async (_name, setup) => {
    setup();
    const h = await harness(fx);
    expect((await h.post(arrange(fx, { kind: "campaign" }))).json.error).toBe("campaign_unavailable");
    expect(h.spawn).not.toHaveBeenCalled();
  });

  // @covers FR-01.82
  it("is refused while another writer holds the campaign", async () => {
    writeCampaign(fx.project, "draft");
    const h = await harness(fx, { campaignLock: async () => Promise.reject(Object.assign(new Error("held"), { code: "ELOCKED" })) });
    expect((await h.post(arrange(fx, { kind: "campaign" }))).json.error).toBe("campaign_unavailable");
  });

  // @covers FR-01.82
  it("sets the campaign back to draft when no session comes up", async () => {
    const md = writeCampaign(fx.project, "draft");
    const h = await harness(fx);
    h.spawn.mockImplementationOnce(() => { throw new Error("no pty"); });
    expect((await h.post(arrange(fx, { kind: "campaign" }))).json.error).toBe("start_failed");
    expect(readFileSync(md, "utf8")).toContain("status: draft");
    expect(h.store.list()).toHaveLength(0);
  });
});

describe("a triage fix start", () => {
  // @covers FR-01.82
  it("promotes the card with the task as reference, only after the session started", async () => {
    writeCard(fx.project);
    const h = await harness(fx);
    h.promote.mockImplementation(async () => {
      expect(h.spawn).toHaveBeenCalled();
      return { kind: "ok" as const, operation: "promote", item: {} };
    });
    const res = await h.post(arrange(fx, { kind: "fix" }));
    expect(res.json.started).toBe(true);
    expect(h.promote).toHaveBeenCalledWith(expect.objectContaining({ projectRoot: fx.project, operation: "promote", itemId: TRIAGE_ID, args: expect.arrayContaining([`--task-ref=EXT:${res.json.taskId}`]) }));
    expect(h.store.get(res.json.taskId!)?.fixNowForTriageId).toBe(TRIAGE_ID);
  });

  // @covers FR-01.82
  it("does not promote when the start fails, and a failed promote still answers started", async () => {
    writeCard(fx.project);
    const h = await harness(fx);
    h.spawn.mockImplementationOnce(() => { throw new Error("no pty"); });
    expect((await h.post(arrange(fx, { kind: "fix" }))).json.error).toBe("start_failed");
    expect(h.promote).not.toHaveBeenCalled();
    h.promote.mockRejectedValueOnce(new Error("tool broke"));
    expect((await h.post(arrange(fx, { kind: "fix" }))).json.started).toBe(true);
  });

  // @covers FR-01.01
  it("writes no triage card and takes no card or campaign once the project is set to 2.0", async () => {
    writeCard(fx.project);
    let version: "1.0" | "2.0" = "1.0";
    const h = await harness(fx, { projects: () => [{ id: "p0", path: fx.project, settings: { shipwrightVersion: version } }] });
    const body = arrange(fx, { kind: "fix" });
    expect((await h.post(body)).json.started).toBe(true);
    version = "2.0";
    const again = await h.post(body);
    expect(again.json.reused).toBe(true);
    expect(h.promote).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.01
  it("is refused for a triage card of a 2.0 project", async () => {
    writeCard(fx.project);
    const h = await harness(fx, { projects: () => [{ id: "p0", path: fx.project, settings: { shipwrightVersion: "2.0" } }] });
    expect((await h.post(arrange(fx, { kind: "fix" }))).json.error).toBe("triage_unavailable");
    expect(h.spawn).not.toHaveBeenCalled();
  });

  const cards: [string, Record<string, unknown> | null, Scenario][] = [
    ["does not exist", null, {}],
    ["was dismissed", { status: "dismissed" }, {}],
    ["is about a pull request, with no Inbox approval", { source: "github", dedupKey: "gh-pr:12" }, {}],
    ["links a pull request, approved only in a session", { detail: "see https://github.com/o/r/pull/4" }, { item: { decidedBy: "operator-turn:t1" } }],
  ];
  // @covers FR-01.82
  it.each(cards)("is refused when the card %s", async (_name, card, scenario) => {
    if (card !== null) writeCard(fx.project, card);
    const h = await harness(fx);
    expect((await h.post(arrange(fx, { kind: "fix", ...scenario }))).json.error).toBe("triage_unavailable");
    expect(h.spawn).not.toHaveBeenCalled();
  });

  // @covers FR-01.82
  it("starts on a pull request card the operator approved in the Inbox", async () => {
    writeCard(fx.project, { source: "github", dedupKey: "gh-pr:12" });
    const h = await harness(fx);
    expect((await h.post(arrange(fx, { kind: "fix", item: {} }))).json.started).toBe(true);
  });

  // @covers FR-01.82
  it("is refused while an open task already works on the card", async () => {
    writeCard(fx.project);
    const h = await harness(fx);
    const open = h.store.create({ title: "mine", cwd: fx.project });
    h.store.patch(open.taskId, { fixNowForTriageId: TRIAGE_ID });
    expect((await h.post(arrange(fx, { kind: "fix" }))).json.error).toBe("triage_unavailable");
  });

  // @covers FR-01.82
  it("knows which cards wait for the operator", () => {
    expect(cardNeedsOperator({ source: "compliance" })).toBe(false);
    expect(cardNeedsOperator({ source: "github", dedupKey: "gh-ci:main" })).toBe(false);
    expect(cardNeedsOperator({ source: "github", dedupKey: "gh-issue:3" })).toBe(true);
    expect(cardNeedsOperator({ source: "manual", dedupKey: "gh-pr-9" })).toBe(true);
    expect(cardNeedsOperator({ source: "github" })).toBe(true);
  });
});
