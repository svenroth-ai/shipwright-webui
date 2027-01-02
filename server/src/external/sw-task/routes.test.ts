import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { Hono } from "hono";
import { afterAll, describe, expect, it } from "vitest";

import type { CliChildSpawnFn } from "../../core/cli-child-spawn.js";
import type { SwBoardStore } from "../../core/sw-board-store.js";
import type { SwDocuments } from "../../core/sw-documents.js";
import type { SwSnapshot } from "../../core/sw-status-reader.js";
import { createSwStopRequests, type SwStopRequests } from "../../core/sw-stop.js";
import { createSwTaskRouter, parseSwTaskId } from "./routes.js";

const ID = "sw:p1:invented-change";
const change = { id: "invented-change", intent: "Invented", next_step: "plan", reason: null, stop: null, open_decisions: null, delivery: null, unavailable: null };

function app(
  snapshot: SwSnapshot = { status: { schema_version: 1, changes: [change] }, error: null },
  run: { active?: boolean; nextStep?: string; stepTime?: string; dataDir?: string; stops?: SwStopRequests; extra?: object; board?: SwBoardStore; spawn?: CliChildSpawnFn; startRun?: () => Promise<{ error: null }>; refresher?: { refresh: () => Promise<void> } } = {},
) {
  const read = new Map<string, string | null>();
  const documents = {
    text: async (_p: string, id: string) => {
      const body = await Promise.resolve(id === "change:invented-change" ? "## Why" : null);
      read.set(id, body);
      return body;
    },
    peek: (_p: string, id: string) => (read.has(id) ? { body: read.get(id) ?? null } : null),
  } as unknown as SwDocuments;
  const router = createSwTaskRouter({ operatorGuard: (_c, next) => next(),
    getProjectById: (id) =>
      id === "p1" || id === "old"
        ? { id, name: id, path: "/p", settings: { shipwrightVersion: id === "p1" ? "2.0" : "1.0" } }
        : undefined,
    status: { read: () => snapshot },
    changes: {
      expire: () => {},
      replace: () => {},
      read: () => ({
        change: {
          schema_version: 1,
          id: "invented-change",
          intent: "Invented",
          run_active: run.active,
          next_step: run.nextStep,
          steps: run.stepTime ? [{ time: run.stepTime, step: "plan" }] : [],
          ...run.extra,
        },
        error: null,
      }),
    },
    turns: { read: () => ({ entries: [], error: null }), forget: () => {} },
    dataDir: run.dataDir,
    stops: run.stops,
    board: run.board,
    spawn: run.spawn,
    startRun: run.startRun,
    refresher: run.refresher ?? { refresh: async () => {} },
    documents,
    hasEntry: () => true,
  });
  const whole = new Hono();
  whole.route("/", router);
  whole.all("*", (c) => c.text("reached the task routes", 418));
  return whole;
}
const get = async (path: string, a = app()) => {
  const res = await a.request(`/api/external/tasks/${path}`);
  return { status: res.status, body: (await res.json()) as Record<string, any> };
};

describe("the task page routes of a 2.0 change", () => {
  it("says the chat is live once sw names a session and a working copy, and that the change is starting before", async () => {
    const frame = async (extra: object, active?: boolean) => (await get(`${ID}/sw-chat`, app(undefined, { active, extra }))).body;
    const named = { client: "claude", session_id: "s", worktree: "/w/one" };
    const setting = process.env.SHIPWRIGHT_SW_TURN_RUNNER;
    try {
      process.env.SHIPWRIGHT_SW_TURN_RUNNER = "0";
      expect(await frame(named)).not.toHaveProperty("live");
      expect((await frame({ client: "claude" }, true)).items.map((i: { id: string }) => i.id)).not.toContain("sw-starting");
      delete process.env.SHIPWRIGHT_SW_TURN_RUNNER;
      expect(await frame(named)).toMatchObject({ live: true });
      process.env.SHIPWRIGHT_SW_TURN_RUNNER = "1";
      expect(await frame(named)).toMatchObject({ live: true });
      const starting = await frame({ client: "claude" }, true);
      expect(starting).not.toHaveProperty("live");
      expect(starting.items.map((i: { id: string }) => i.id)).toContain("sw-starting");
      expect((await frame({ client: "codex" }, true)).items.map((i: { id: string }) => i.id)).not.toContain("sw-starting");
    } finally {
      if (setting === undefined) delete process.env.SHIPWRIGHT_SW_TURN_RUNNER;
      else process.env.SHIPWRIGHT_SW_TURN_RUNNER = setting;
    }
  });

  // @covers FR-01.66
  it("answers the change as a read-only task with an empty transcript", async () => {
    expect((await get(ID)).body.task).toMatchObject({ taskId: ID, title: "invented-change", readOnly: true });
    expect((await get(`${ID}/transcript`)).body.status).toBe("missing");
    expect((await get(`${ID}/session-info`)).body).toEqual({ status: "missing" });
    expect((await get(`${ID}/sw-chat`)).body).toEqual({ items: [{ kind: "notice", id: "sw-no-steps", level: "info", text: "No steps reported" }], entries: [] });
    expect((await get(`${ID}/answers`)).body).toEqual({ answers: [] });
    const probe = await app().request(`/api/external/tasks/${ID}/session-file/probe`, { method: "POST", body: JSON.stringify({ paths: ["a.md"] }) });
    expect(await probe.json()).toEqual({ results: [{ openable: false, reason: "not_found" }] });
  });

  // @covers FR-01.66
  it("builds the Mission view from the export and serves the change's text", async () => {
    const one = app();
    expect((await get(`${ID}/mission-context`, one)).body.context.record.pending).toBe(true);
    await new Promise((resolve) => setImmediate(resolve));
    const { body } = await get(`${ID}/mission-context`, one);
    expect(body.context.record.summary).toBe("Invented");
    expect(body.context.artifacts[0].detail.documentId).toBe("sw-spec");
    expect((await get(`${ID}/mission-context/documents/sw-spec`)).body.document.body).toBe("## Why");
    expect((await get(`${ID}/mission-context/documents/other`)).status).toBe(404);
  });

  // @covers FR-01.66
  it("refuses every writing request with a plain reason and lets no other route see the id", async () => {
    const writes: Array<[string, string]> = [["POST", "/launch"], ["POST", "/fork"], ["PATCH", ""], ["POST", "/close"], ["POST", "/backlog"], ["POST", "/reopen"], ["PUT", "/column"], ["DELETE", ""], ["POST", "/view"], ["POST", "/answer"], ["POST", "/start-in-terminal"]];
    for (const [method, sub] of writes) {
      const res = await app().request(`/api/external/tasks/${ID}${sub}`, { method });
      expect([method, sub, res.status]).toEqual([method, sub, 409]);
      expect(((await res.json()) as { code: string }).code).toBe("sw_read_only");
    }
  });

  const placing = (column: unknown, board: Map<string, unknown>, a?: Parameters<typeof app>[0], fail?: string) =>
    app(a, { board: {
      load: () => ({}),
      save: async () => {},
      remove: async () => {},
      columns: () => Object.fromEntries(board) as never,
      saveColumn: async (_path, id, placed) => {
        if (fail) throw new Error(fail);
        board.set(id, placed);
      },
    } }).request(`/api/external/tasks/${ID}/column`, { method: "POST", body: JSON.stringify({ column }) });

  // @covers FR-01.01
  it("keeps the column a change's card is put in and answers the card with it", async () => {
    const board = new Map<string, unknown>();
    const res = await placing("done", board);
    expect(res.status).toBe(200);
    expect((await res.json()) as object).toMatchObject({ task: { taskId: ID, boardColumn: "done" } });
    expect(board.get("invented-change")).toEqual({ column: "done", delivered: false });
  });

  // @covers FR-01.01
  it("notes that the change was delivered when its card was placed", async () => {
    const board = new Map<string, unknown>();
    const delivered = { ...change, delivery: { status: "delivered", date: null, revision: null } };
    await placing("backlog", board, { status: { schema_version: 1, changes: [delivered] }, error: null });
    expect(board.get("invented-change")).toEqual({ column: "backlog", delivered: true });
  });

  // @covers FR-01.01
  it("keeps no column for an unknown column or change, a change not read yet, or a failed write", async () => {
    const board = new Map<string, unknown>();
    expect((await placing("elsewhere", board)).status).toBe(400);
    expect((await placing("done", board, { status: { schema_version: 1, changes: [] }, error: null })).status).toBe(404);
    expect((await placing("done", board, { status: null, error: null })).status).toBe(409);
    const failed = await placing("done", board, undefined, "disk full");
    expect(failed.status).toBe(500);
    expect(((await failed.json()) as { error: string }).error).toContain("disk full");
    expect(board.size).toBe(0);
  });

  // @covers FR-01.66
  it("leaves stored tasks alone and knows no unlisted change, notice card or 1.0 project", async () => {
    expect((await app().request("/api/external/tasks/1234/launch", { method: "POST" })).status).toBe(418);
    expect((await app().request("/api/external/tasks")).status).toBe(418);
    expect((await get("sw:p1:unlisted")).status).toBe(404);
    expect((await get("sw:p1::status")).status).toBe(404);
    expect((await get("sw:old:invented-change")).status).toBe(404);
    expect(parseSwTaskId("sw:p1:-rf")).toBeNull();
  });

  // @covers FR-01.66
  it("opens the page while the project is still being read", async () => {
    const { body } = await get(ID, app({ status: null, error: null }));
    expect(body.task).toMatchObject({ taskId: ID, title: "invented-change", state: "idle", swPending: true });
    const failed = await get(ID, app({ status: null, error: "The status command failed." }));
    expect(failed.body.task.readOnlyNote).toContain("The status command failed.");
  });
});

describe("a run of this server that ended early", () => {
  const dataDir = mkdtempSync(path.join(tmpdir(), "sw-last-run-"));
  afterAll(() => rmSync(dataDir, { recursive: true, force: true }));
  const put = (stamp: string, exit: unknown, log = "") => {
    const folder = path.join(dataDir, "sw-runs", "p1", "invented-change", stamp);
    mkdirSync(folder, { recursive: true });
    writeFileSync(path.join(folder, "output.log"), log);
    if (exit) writeFileSync(path.join(folder, "exit.json"), JSON.stringify(exit));
  };
  const notes = async (run: Parameters<typeof app>[1]) => {
    const { body } = await get(`${ID}/mission-context`, app(undefined, { dataDir, ...run }));
    return body.context.record.feed.cards.filter((c: { kind: string }) => c.kind === "note").map((c: { text: string }) => c.text).join("|");
  };

  // @covers FR-01.01
  it("is named on the task page of an idle change, with how to run it again", async () => {
    put("2026-01-01", { code: 2, endedAt: "2026-01-01T10:00:00Z" }, '{"step":"stop","reason":"Claude session did not start"}\n');
    const text = await notes({ active: false });
    expect(text).toContain("The last run stopped: Claude session did not start");
    expect(text).toContain("python -m sw loop invented-change");
    expect(await notes({ active: false, nextStep: "build" })).not.toContain("python -m sw"); // Resume is offered there
    expect(await notes({ active: true })).not.toContain("The last run stopped");
    expect(await notes({ active: false, stepTime: "2026-01-02T00:00:00Z" })).not.toContain("The last run stopped");
  });

  // @covers FR-01.01
  it("is silent when the newest run works or ended in order", async () => {
    put("2026-01-02", null);
    expect(await notes({ active: false })).not.toContain("The last run stopped");
    put("2026-01-03", { code: 4 });
    expect(await notes({ active: false })).not.toContain("The last run stopped");
  });
});

describe("New change through the task page router", () => {
  // @covers FR-01.01
  it("is mounted there", async () => {
    const res = await app().request("/api/external/projects/p1/sw-changes", { method: "POST", body: "{}" });
    expect(res.status).toBe(400);
  });
});

describe("the header of a change's task page", () => {
  // @covers FR-01.01
  it("follows the same export as the feed, not the older project snapshot", async () => {
    const stale: SwSnapshot = { status: { schema_version: 1, changes: [{ ...change, next_step: "build" }] }, error: null };
    const page = app(stale, { active: false, nextStep: "stop" });
    const { body } = await get(ID, page);
    expect(body.task).toMatchObject({ state: "idle", taskStateId: "blocked" });
  });

  // @covers FR-01.01
  it("offers Resume for an idle change and not for a running one", async () => {
    expect((await get(ID, app(undefined, { active: false, nextStep: "build" }))).body.task.swResume).toBe(true);
    expect((await get(ID, app(undefined, { active: true, nextStep: "build" }))).body.task.swResume).toBe(false);
    // A guided change idle at clarify has asked nothing yet: there is no Inbox entry, so Resume runs the step.
    expect((await get(ID, app(undefined, { active: false, nextStep: "clarify" }))).body.task.swResume).toBe(true);
    expect((await get(ID, app(undefined, { nextStep: "build" }))).body.task.swResume).toBe(false);
  });
});

describe("a requested stop and an idle clarify on the task page", () => {
  const note = async (page: ReturnType<typeof app>) =>
    (await get(`${ID}/mission-context`, page)).body.context.record.feed.cards
      .filter((c: { kind: string }) => c.kind === "note")
      .map((c: { text: string }) => c.text)
      .join("|");

  // @covers FR-01.01
  it("says the stop is waiting while the run works and offers Stop run", async () => {
    const stops = createSwStopRequests();
    stops.remember("/p", "invented-change", "The stop takes effect after the current step: x", null);
    expect(await note(app(undefined, { active: true, nextStep: "build", stops }))).toContain("after the current step");
    // Asked once: the page offers no second "Stop run", and the chat frame says what the feed says.
    const asked = app(undefined, { active: true, nextStep: "build", stops });
    expect((await get(ID, asked)).body.task).toMatchObject({ swStop: false, swStopping: true });
    expect(JSON.stringify((await get(`${ID}/sw-chat`, asked)).body.items)).toContain("after the current step");
    expect((await get(ID, app(undefined, { active: true, nextStep: "build" }))).body.task.swStop).toBe(true);
    expect((await get(ID, app(undefined, { active: false, nextStep: "build" }))).body.task.swStop).toBe(false);
    expect(await note(app(undefined, { active: false, nextStep: "build", stops }))).not.toContain("after the current step");
  });

  // @covers FR-01.01
  it("does not call an idle clarify a wait", async () => {
    const { body } = await get(ID, app(undefined, { active: false, nextStep: "clarify" }));
    expect(body.task).toMatchObject({ state: "idle", swResume: true });
    expect(body.task.taskStateId).toBeUndefined();
  });
});

describe("a recorded stop on the task page", () => {
  const stopped = async (answerKind: string, question: string, unavailable: string | null) => {
    const extra = { reason: question, question: { question, answer_kind: answerKind, unavailable } };
    const page = app(undefined, { active: false, nextStep: "stop", extra });
    const { body } = await get(`${ID}/mission-context`, page);
    const task = (await get(ID, page)).body.task;
    return { task, text: body.context.record.feed.cards.map((c: { text: string }) => c.text).join("|") };
  };

  // @covers FR-01.01
  it("reads an operator's stop as stopped, with Resume", async () => {
    const { task, text } = await stopped("resume", "Stopped by the operator", null);
    expect(text).toContain("Stopped: Stopped by the operator");
    expect(text).not.toContain("Open question");
    expect(task.swResume).toBe(true);
  });

  // @covers FR-01.01
  it("reads an author's question as an open question, without Resume", async () => {
    const { task, text } = await stopped("unknown", "Which colour?", "How to answer it is not recorded.");
    expect(text).toContain("Open question: Which colour?|How to answer it is not recorded.");
    expect(text).not.toContain("Stopped:");
    expect(task.swResume).toBe(false);
  });
});

describe("Stop run through the task router", () => {
  // @covers FR-01.01
  it("shows the note on the page it was requested from", async () => {
    const spawn: CliChildSpawnFn = async (command, args) => ({
      code: 0,
      stderr: "",
      stdout:
        command === "git"
          ? "worktree /p/w\nbranch refs/heads/change/invented-change\n"
          : args.includes("stop")
            ? '{"step": "stop-requested", "reason": "Waiting for the step."}'
            : JSON.stringify({ schema_version: 1, id: "invented-change", intent: "Invented", next_step: "build", run_active: true, steps: [], reviews: [] }),
    });
    const page = app(undefined, { active: true, nextStep: "build", stops: createSwStopRequests(), spawn });
    const res = await page.request("/api/external/projects/p1/sw-changes/invented-change/stop", { method: "POST" });
    expect(res.status).toBe(200);
    const { body } = await get(`${ID}/mission-context`, page);
    expect(body.context.record.feed.cards.map((c: { text: string }) => c.text)).toContain("Waiting for the step.");
  });
});

describe("a change started a moment ago that could not be read", () => {
  // @covers FR-01.01
  it("waits on its page instead of being not found", async () => {
    const dataDir = mkdtempSync(path.join(tmpdir(), "sw-unread-"));
    const spawn: CliChildSpawnFn = async (command, args) => ({
      code: args.includes("status") ? 1 : 0,
      stderr: "",
      stdout: command === "git" ? "worktree /p/w\nbranch refs/heads/change/brand-new\n" : "",
    });
    const page = app(undefined, { dataDir, spawn, startRun: async () => ({ error: null }) });
    expect((await page.request("/api/external/tasks/sw:p1:brand-new")).status).toBe(404);
    await page.request("/api/external/projects/p1/sw-changes", {
      method: "POST",
      body: JSON.stringify({ title: "Brand new", client: "codex", mode: "guided" }),
    });
    const res = await page.request("/api/external/tasks/sw:p1:brand-new");
    expect([res.status, ((await res.json()) as { task: { swPending?: boolean } }).task.swPending]).toEqual([200, true]);
    rmSync(dataDir, { recursive: true, force: true });
  });
});
