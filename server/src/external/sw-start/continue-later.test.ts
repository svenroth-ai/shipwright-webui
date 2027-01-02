/* "Resume" answers from what the operator was shown and runs `sw` behind the answer. Invented ids. */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { CliChildSpawnFn } from "../../core/cli-child-spawn.js";
import { swTaskCards } from "../../core/sw-board.js";
import type { SwChangeDetail } from "../../core/sw-change-reader.js";
import { swChatFrame } from "../../core/sw-chat.js";
import { swInboxEntries } from "../../core/sw-inbox.js";
import { swLastRunFailure, swNewestRun, swRunFolder } from "../../core/sw-last-run.js";
import { SW_RESUME_UNFINISHED, swLateChangeNote, swRememberResume } from "../../core/sw-late-failures.js";
import { createSwStartRouter } from "./routes.js";

const change = { schema_version: 1, id: "a-button", intent: "A button", next_step: "plan", reason: null, stop: null, open_decisions: [], run_active: false, delivery: null, unavailable: null };
const answer = (stdout: string, code = 0) => ({ code, stdout, stderr: "" });
const URL = "/api/external/projects/p1/sw-changes/a-button/continue";
const BUSY = "A run is already working on this change.";
const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const temp = () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "sw-later-"));
  dirs.push(dir);
  return dir;
};

function setup(held: Partial<SwChangeDetail> | null, spawn: CliChildSpawnFn, startRun = vi.fn(async (_request: { folder: string }) => ({ error: null as string | null }))) {
  const dataDir = temp();
  const project = temp();
  writeFileSync(path.join(project, "sw.py"), "");
  const busy = new Set<string>();
  const app = createSwStartRouter({
    operatorGuard: (_c, next) => next(),
    getProjectById: () => ({ id: "p1", path: "/p", settings: { shipwrightVersion: "2.0" } }) as never,
    hasEntry: () => true, dataDir, startRun, spawn, busy,
    known: () => (held ? ({ ...change, ...held } as SwChangeDetail) : null),
  });
  const post = () => app.request(URL, { method: "POST" });
  const runs = swRunFolder(dataDir, "p1", "a-button");
  /** What each view says of the change, given what `sw` then exports. */
  const views = (read: object = change) => {
    const now = { ...change, ...read };
    const status = { schema_version: 1, changes: [now], campaigns: [] };
    const reader = { read: () => ({ status, error: null }) };
    const settings = { shipwrightVersion: "2.0" as const };
    return {
      note: swLateChangeNote(runs, now),
      card: swTaskCards({ id: "p1", path: "/p", settings }, reader.read() as never, { load: () => ({}) }, dataDir)[0].readOnlyNote,
      inbox: swInboxEntries({ getKnownProjectIds: () => ["p1"], getProjectById: () => ({ id: "p1", path: project, settings }), dataDir }, reader as never),
      chat: swChatFrame("p1", { change: now as never, error: null }, runs).items.map((item) => ("text" in item ? item.text : "")),
    };
  };
  return { post, startRun, busy, runs, views };
}

const sw = (read: object): CliChildSpawnFn =>
  async (command) => (command === "git" ? answer("worktree /p/w\nbranch refs/heads/change/a-button\n") : answer(JSON.stringify(read)));
const settled = (busy: Set<string>) => vi.waitFor(() => expect(busy.size).toBe(0));
const later = () => new Date(Date.now() + 120_000).toISOString();

// @covers FR-01.01
describe("Resume answered before sw ran", () => {
  it("answers at once, starts one run for two clicks or two tabs, and again after it let go", async () => {
    let release = () => {};
    const gate = new Promise<void>((done) => (release = done));
    const spawn = vi.fn<CliChildSpawnFn>(async (command, args, options) => {
      await gate;
      return sw(change)(command, args, options);
    });
    const { post, startRun, busy } = setup({}, spawn);
    const answers = await Promise.all([post(), post()]);
    expect(answers.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await post()).status).toBe(409);
    expect(startRun).not.toHaveBeenCalled();
    release();
    await settled(busy);
    expect(startRun).toHaveBeenCalledTimes(1);
    expect((await post()).status).toBe(200);
    await settled(busy);
    expect(startRun).toHaveBeenCalledTimes(2);
  });

  it.each<[string, Partial<SwChangeDetail>, RegExp]>([
    ["delivered", { delivery: { status: "delivered" } }, /already delivered/],
    ["worked on", { run_active: true }, /already working/],
  ])("refuses at once, with its sentence, a change that is %s", async (_name, held, words) => {
    const { post, startRun, busy } = setup(held, sw(change));
    const res = await post();
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: string }).error).toMatch(words);
    expect(startRun).not.toHaveBeenCalled();
    expect(busy.size).toBe(0);
  });

  it("says a run that died right after it in the Inbox, where no stop is left, and on card and chat", async () => {
    const died = vi.fn(async (request: { folder: string }) => {
      mkdirSync(request.folder, { recursive: true });
      writeFileSync(path.join(request.folder, "exit.json"), JSON.stringify({ code: 1, error: "no model" }));
      return { error: "no model" as string | null };
    });
    const { post, busy, views } = setup({}, sw(change), died);
    expect((await post()).status).toBe(200);
    await settled(busy);
    const seen = views();
    expect(seen.note).toContain("its run stopped at once: no model");
    const said = 'The run broke off at the step "Plan" (exit code 1).\n\nNo decision is needed. Resume starts a run.';
    expect(seen.inbox).toMatchObject([{ refId: "a-button", notice: "error", text: said }]);
    expect(JSON.stringify(seen.inbox)).not.toContain("sw loop");
    expect(seen.card).toBe(seen.note);
    expect(seen.chat).toContain(seen.note);
  });

  it("does not show an old failure on a later stop", async () => {
    const { post, busy, views } = setup({}, sw({ ...change, run_active: true }));
    await post();
    await settled(busy);
    expect(views().note).toBe(BUSY);
    const stopped = { next_step: "stop", last_activity: later(), question: { question: "Which colour?", answer_kind: "resume" } };
    const seen = views(stopped);
    expect(seen.note).toBeNull();
    expect(seen.inbox.map((entry) => entry.text).join()).not.toContain(BUSY);
    expect(views().note).toBeNull();
  });

  it("keeps a refusal out of the run folders, so the real run is still what is told about", async () => {
    const { post, busy, runs, views } = setup({}, sw({ ...change, run_active: true }));
    const real = "2026-12-01T00-00-00-000Z";
    mkdirSync(path.join(runs, real), { recursive: true });
    await post();
    await settled(busy);
    expect(views().note).toBe(BUSY);
    expect(views().note).not.toContain("The last run stopped");
    expect(swNewestRun(runs)).toBe(real);
    // The real run ends badly afterwards: its own reason is the newest run's.
    writeFileSync(path.join(runs, real, "exit.json"), JSON.stringify({ code: 1, error: "crashed", endedAt: later() }));
    expect(swLastRunFailure(runs, [])).toBe("The last run stopped: crashed");
  });

  it("writes the intent down before it answers, and says a restart in between", async () => {
    let release = () => {};
    const gate = new Promise<void>((done) => (release = done));
    const { post, busy, runs, views } = setup({}, async (command, args, options) => {
      await gate;
      return sw(change)(command, args, options);
    });
    expect((await post()).status).toBe(200);
    // On disk already; while this server is at it nothing is said.
    expect(views().note).toBeNull();
    release();
    await settled(busy);
    expect(views().note).toBeNull();
    // What a server that went away leaves behind.
    swRememberResume(runs);
    expect(views().note).toBe(SW_RESUME_UNFINISHED);
    expect(views().inbox).toMatchObject([{ text: SW_RESUME_UNFINISHED }]);
    mkdirSync(path.join(runs, later().replace(/[:.]/g, "-")), { recursive: true });
    expect(views().note).toBeNull();
  });
});
