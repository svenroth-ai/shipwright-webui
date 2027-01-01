/*
 * The stop identifier through the "Resume" route and the Inbox answer route: passed on as the browser sent it,
 * refused when it is none, and a refusal of `sw` said in one sentence after one fresh read. Invented changes only.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";

import { createSwRunCommands } from "../../core/sw-decide.js";
import { swOfferedActions } from "../../core/sw-continue.js";
import { swProjectQuestions } from "../../core/sw-inbox.js";
import { buildSwMissionContext } from "../../core/sw-mission.js";
import { swLateNote } from "../../core/sw-late-failures.js";
import { swRunFolder } from "../../core/sw-last-run.js";
import type { SwStatus } from "../../core/sw-status-reader.js";
import { SW_CORE_QUESTION_GONE, SW_QUESTION_GONE } from "../../core/sw-stop-id.js";
import { createSwAnswerRouter } from "../inbox/_sw-answer.js";
import { createSwStartRouter } from "./routes.js";

const dir = mkdtempSync(path.join(tmpdir(), "sw-stop-id-"));
writeFileSync(path.join(dir, "sw.py"), "");
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const SHOWN = "a".repeat(32);
const NOW = "b".repeat(32);
const project = { id: "p1", path: dir, settings: { shipwrightVersion: "2.0" } };
const stopped = {
  schema_version: 1, id: "one", intent: "x", next_step: "stop", stop_id: NOW, reason: "Held", run_active: false, steps: [], reviews: [],
  question: { question: "Held", answer_kind: "resume", unavailable: null },
};
const refusal = { code: 1, stdout: "", stderr: JSON.stringify({ step: "stop", reason: SW_CORE_QUESTION_GONE }) };
const ok = { code: 0, stderr: "" };

const other = { code: 1, stdout: "", stderr: JSON.stringify({ step: "stop", reason: "Commit pending changes" }) };

function continueRoute({ known = false, refuse = false as boolean | typeof other, now = stopped as object } = {}) {
  const spawn = vi.fn(async (command: string, args: string[]) => {
    if (command === "git") return { ...ok, stdout: "worktree /p/w\nbranch refs/heads/change/one\n" };
    if (args.includes("status")) return { ...ok, stdout: JSON.stringify(now) };
    return refuse ? (refuse === true ? refusal : refuse) : { ...ok, stdout: "" };
  });
  const startRun = vi.fn(async () => ({ error: null }));
  const replace = vi.fn();
  const dataDir = mkdtempSync(path.join(dir, "data-"));
  const app = createSwStartRouter({
    operatorGuard: (_c, next) => next(), getProjectById: () => project as never, spawn, startRun,
    adder: { add: vi.fn() }, changes: { expire: vi.fn(), replace }, dataDir, hasEntry: () => true,
    ...(known ? { known: () => stopped as never } : {}),
  });
  const post = (body?: unknown) =>
    app.request("/api/external/projects/p1/sw-changes/one/continue", { method: "POST", ...(body ? { body: JSON.stringify(body) } : {}) });
  const resumes = () => spawn.mock.calls.filter(([, args]) => args.includes("resume")).map(([, args]) => args.slice(2));
  const reads = () => spawn.mock.calls.filter(([, args]) => args.includes("status")).length;
  return { post, resumes, reads, startRun, replace, runs: swRunFolder(dataDir, "p1", "one") };
}

// @covers FR-01.04
describe.each([["after a read", false], ["answered early", true]])("Resume with a stop identifier, %s", (_name, known) => {
  it("passes the identifier of the request, not the one of the status", async () => {
    const { post, resumes, startRun } = continueRoute({ known });
    expect((await post({ stopId: SHOWN })).status).toBe(200);
    expect(resumes()).toEqual([["resume", "one", "--stop-id", SHOWN]]);
    await vi.waitFor(() => expect(startRun).toHaveBeenCalled());
  });

  it.each([["no body", undefined], ["a null identifier", { stopId: null }]])("resumes as before with %s", async (_n, body) => {
    const { post, resumes } = continueRoute({ known });
    expect((await post(body)).status).toBe(200);
    await vi.waitFor(() => expect(resumes()).toEqual([["resume", "one"]]));
  });

  it("says one sentence where sw refuses, reads the change once more and starts nothing", async () => {
    const { post, resumes, reads, startRun, runs } = continueRoute({ known, refuse: true });
    const res = await post({ stopId: SHOWN });
    expect([res.status, await res.json()]).toEqual([409, { error: SW_QUESTION_GONE, stale: true }]);
    expect(resumes()).toHaveLength(1);
    expect(reads()).toBe(2);
    expect(startRun).not.toHaveBeenCalled();
    expect(swLateNote(runs)).toBeNull();
  });
});

// @covers FR-01.04
describe.each([["after a read", false], ["answered early", true]])("a Resume with an identifier that fails otherwise, %s", (_name, known) => {
  it("reads once more, says the core's own sentence and keeps no late failure", async () => {
    const { post, reads, startRun, runs } = continueRoute({ known, refuse: other });
    const res = await post({ stopId: SHOWN });
    expect([res.status, await res.json()]).toEqual([409, { error: "Commit pending changes", stale: true }]);
    expect(reads()).toBe(2);
    expect(startRun).not.toHaveBeenCalled();
    expect(swLateNote(runs)).toBeNull();
  });

  it("starts no loop where no stop stands any more, and does as before without an identifier", async () => {
    const moved = { ...stopped, next_step: "implement", stop_id: null, question: null };
    const { post, resumes, startRun, runs } = continueRoute({ known, now: moved });
    const res = await post({ stopId: SHOWN });
    expect([res.status, await res.json()]).toEqual([409, { error: SW_QUESTION_GONE, stale: true }]);
    expect(resumes()).toEqual([]);
    expect(startRun).not.toHaveBeenCalled();
    expect(swLateNote(runs)).toBeNull();
    expect((await post()).status).toBe(200);
    await vi.waitFor(() => expect(startRun).toHaveBeenCalledTimes(1));
  });
});

// @covers FR-01.04
describe("a malformed stop identifier", () => {
  it.each(["", "A".repeat(32), "a".repeat(31), `${"a".repeat(32)} --x`, 7, ["a".repeat(32)]])("is refused: %j", async (stopId) => {
    const resume = continueRoute();
    expect((await resume.post({ stopId })).status).toBe(400);
    expect(resume.reads()).toBe(0);
    const inbox = answerRoute();
    expect((await inbox.post({ ...answer, stopId })).status).toBe(400);
    expect(inbox.spawn).not.toHaveBeenCalled();
  });
});

const answer = { type: "answer", decisionId: "one-answer", question: "Which way?", answer: "Left." };
const asked = {
  schema_version: 1,
  changes: [{
    id: "one", next_step: "stop", stop_id: NOW,
    question: { question: "Which way?", answer_kind: "decision", unavailable: null, decision: { id: "one-answer", question: "Which way?", type: "engineering", affected: ["FR-01.01"] } },
  }],
} as unknown as SwStatus;

function answerRoute(refused: "decide" | "resume" | null = null) {
  const spawn = vi.fn(async (command: string, args: string[], _options: { input?: string }) => {
    if (command === "git") return { ...ok, stdout: "worktree /p/w\nbranch refs/heads/change/one\n" };
    return args[2] === refused ? refusal : { ...ok, stdout: "" };
  });
  const refresh = vi.fn(async () => {});
  const expire = vi.fn();
  const router = createSwAnswerRouter({
    getProjectById: () => project, operatorGuard: (_c, next) => next(), swReader: { read: () => ({ status: asked, error: null }), refresh },
    swRunCommands: createSwRunCommands(spawn as never), swContinue: async () => ({}), swChanges: { expire },
  });
  const post = (body: unknown) =>
    router.app.request("/api/external/inbox/sw/p1/one", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const writes = () => spawn.mock.calls.filter(([command]) => command !== "git").map(([, args, o]) => [args.slice(2), o.input]);
  return { post, spawn, writes, refresh, expire };
}

// @covers FR-01.04
describe("an Inbox answer with a stop identifier", () => {
  const record = { id: "one-answer", type: "engineering", question: "Which way?", answer: "Left.", affected: ["FR-01.01"] };

  it("puts the identifier of the request into the record and the resume", async () => {
    const { post, writes } = answerRoute();
    expect((await post({ ...answer, stopId: SHOWN })).status).toBe(200);
    expect(writes()).toEqual([
      [["decide", "one"], JSON.stringify({ ...record, stop_id: SHOWN })],
      [["resume", "one", "--stop-id", SHOWN], undefined],
    ]);
  });

  it.each([["none", {}], ["null", { stopId: null }]])("writes as before with %s", async (_n, extra) => {
    const { post, writes } = answerRoute();
    expect((await post({ ...answer, ...extra })).status).toBe(200);
    expect(writes()).toEqual([[["decide", "one"], JSON.stringify(record)], [["resume", "one"], undefined]]);
  });

  it("says one sentence where sw refuses, reads once more and does not retry", async () => {
    const { post, writes, refresh, expire } = answerRoute("decide");
    const res = await post({ ...answer, stopId: SHOWN });
    expect([res.status, await res.json()]).toEqual([409, { error: SW_QUESTION_GONE, stale: true }]);
    expect(writes()).toHaveLength(1);
    expect(refresh).toHaveBeenCalledTimes(2); // the check before the write, and one after the refusal
    expect(expire).toHaveBeenCalledTimes(1);
  });

  it("names no command to type where only the resume was refused", async () => {
    const { post } = answerRoute("resume");
    const res = await post({ ...answer, stopId: SHOWN });
    expect([res.status, await res.json()]).toEqual([409, { error: `The decision is recorded, but the change was not resumed. ${SW_QUESTION_GONE}`, recorded: true }]);
  });
});

// @covers FR-01.04
describe("the identifier beside the words of the Mission feed", () => {
  it("is the one of the change the feed was built from, and only at a stop", () => {
    const record = (change: object) => buildSwMissionContext("one", { change: change as never, error: null }, { available: false }).record;
    expect(record(stopped).swStopId).toBe(NOW);
    expect(record({ ...stopped, next_step: "implement" })).not.toHaveProperty("swStopId");
  });
});

// @covers FR-01.04
describe("the identifier a card or page is drawn with", () => {
  it("is on the Inbox action and on the offered actions, and absent without one", () => {
    expect(swProjectQuestions("p", { status: asked, error: null })[0]!.action).toMatchObject({ stopId: NOW });
    expect(swOfferedActions(stopped as never)).toMatchObject({ swResume: true, swStopId: NOW });
    const older = { ...stopped, stop_id: null };
    expect(swProjectQuestions("p", { status: { schema_version: 1, changes: [older] } as never, error: null })[0]!.action).toEqual({ type: "resume", question: "Held" });
    expect(swOfferedActions(older as never)).not.toHaveProperty("swStopId");
  });
});
