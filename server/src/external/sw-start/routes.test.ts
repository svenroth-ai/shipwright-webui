import { describe, expect, it, vi } from "vitest";

import type { CliChildSpawnFn } from "../../core/cli-child-spawn.js";
import { createSwStartRouter, type SwStartRouterDeps } from "./routes.js";

const project = { id: "p1", path: "/p", settings: { shipwrightVersion: "2.0" as const } };
const answer = (stdout: string, code = 0) => ({ code, stdout, stderr: "" });
const change = { schema_version: 1, id: "a-button", intent: "A button", next_step: "plan", reason: null, stop: null, open_decisions: [], delivery: null, unavailable: null };

function setup(over: Partial<SwStartRouterDeps> = {}) {
  const spawn = vi.fn<CliChildSpawnFn>(async (command, args) => {
    if (command === "git") return answer("worktree /p/w\nbranch refs/heads/change/a-button\n");
    return args.includes("start") ? answer("{}") : answer(JSON.stringify(change));
  });
  const add = vi.fn();
  const startRun = vi.fn(async () => ({ error: null as string | null }));
  const app = createSwStartRouter({ operatorGuard: (_c, next) => next(),
    getProjectById: (id) => (id === "p1" ? (project as never) : id === "old" ? ({ id, path: "/o" } as never) : undefined),
    spawn, startRun, adder: { add }, dataDir: "/data", hasEntry: () => true, ...over,
  });
  const post = (id = "p1", body: unknown = { title: "A button", client: "claude", mode: "autonomous" }) =>
    app.request(`/api/external/projects/${id}/sw-changes`, { method: "POST", body: JSON.stringify(body) });
  return { post, spawn, add, startRun };
}

describe("POST .../sw-changes", () => {
  // @covers FR-01.01
  it("starts the change and puts it into the snapshot before answering", async () => {
    const { post, add } = setup();
    const res = await post();
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ changeId: "a-button", taskId: "sw:p1:a-button" });
    expect(add).toHaveBeenCalledWith("/p", expect.objectContaining({ id: "a-button" }));
  });

  // @covers FR-01.01
  it("runs nothing for a 1.0 project, a folder without sw or a bad request", async () => {
    const { post, spawn } = setup();
    expect((await post("old")).status).toBe(404);
    expect((await post("p1", { title: "!!!", client: "claude", mode: "guided" })).status).toBe(400);
    expect((await setup({ hasEntry: () => false, spawn }).post()).status).toBe(409);
    expect(spawn).not.toHaveBeenCalled();
  });

  // @covers FR-01.01
  it("answers a refusal of sw in its own words and reads nothing", async () => {
    const spawn = vi.fn<CliChildSpawnFn>(async () => answer('{"step":"stop","reason":"Commit pending changes"}', 2));
    const { post, add } = setup({ spawn });
    const res = await post();
    expect([res.status, await res.json()]).toEqual([409, { error: "Commit pending changes" }]);
    expect(add).not.toHaveBeenCalled();
    expect(spawn).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.01
  it("shows the change whose run stopped at once, with why", async () => {
    const { post, add } = setup({ startRun: async () => ({ error: "no model" }) });
    const res = await post();
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ changeId: "a-button", error: expect.stringContaining("no model") });
    expect(add).toHaveBeenCalled();
  });

  // @covers FR-01.01
  it("starts one change once while the first click is still working", async () => {
    let release = () => {};
    const startRun = vi.fn(() => new Promise<{ error: null }>((resolve) => (release = () => resolve({ error: null }))));
    const { post } = setup({ startRun });
    const first = post();
    await vi.waitFor(() => expect(startRun).toHaveBeenCalled());
    expect((await post()).status).toBe(409);
    release();
    expect((await first).status).toBe(201);
    expect(startRun).toHaveBeenCalledTimes(1);
  });
});

describe("a start that did not answer", () => {
  // @covers FR-01.01
  it("is reported as unknown and the change is shown if it exists", async () => {
    const spawn = vi.fn<CliChildSpawnFn>(async (_c, args) =>
      args.includes("start") ? { code: null, stdout: "", stderr: "", spawnError: "timeout" } : answer(JSON.stringify(change)),
    );
    const { post, add } = setup({ spawn });
    const res = await post();
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: expect.stringContaining("It is not known what was recorded") });
    expect(add).toHaveBeenCalled();
  });
});

describe("POST .../sw-changes/:changeId/continue", () => {
  const resume = async (over: Partial<SwStartRouterDeps> = {}, current: Record<string, unknown> = {}) => {
    const spawn = vi.fn<CliChildSpawnFn>(async (command) =>
      command === "git"
        ? answer("worktree /p/w\nbranch refs/heads/change/a-button\n")
        : answer(JSON.stringify({ ...change, run_active: false, ...current })),
    );
    const replace = vi.fn();
    const changes = { expire: vi.fn(), replace };
    const { add, startRun } = setup({ spawn, changes, ...over });
    const app = createSwStartRouter({ operatorGuard: (_c, next) => next(),
      getProjectById: () => project as never, spawn, startRun, adder: { add }, changes, dataDir: "/data", hasEntry: () => true, ...over,
    });
    const res = await app.request("/api/external/projects/p1/sw-changes/a-button/continue", { method: "POST" });
    return { res, add, replace, startRun, spawn };
  };

  // @covers FR-01.01
  it("reads the change, starts a loop and forgets what the page showed", async () => {
    const { res, add, replace, startRun } = await resume();
    expect(res.status).toBe(200);
    expect(startRun).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledWith("/p", expect.objectContaining({ id: "a-button" }));
    expect(add).toHaveBeenCalled();
  });

  // @covers FR-01.01
  it("starts nothing for a change a run works on", async () => {
    const { res, startRun } = await resume({}, { run_active: true });
    expect([res.status, await res.json()]).toEqual([409, { error: "A run is already working on this change." }]);
    expect(startRun).not.toHaveBeenCalled();
  });

  // @covers FR-01.01
  it.each(["unknown", "unavailable"])("leaves a stop of kind %s alone and shows sw's text", async (kind) => {
    const { res, startRun, spawn } = await resume({}, { next_step: "stop", question: { answer_kind: kind, question: "Which colour?", unavailable: "Why it stays" } });
    expect([res.status, await res.json()]).toEqual([409, { error: "Why it stays" }]);
    expect(startRun).not.toHaveBeenCalled();
    expect(spawn.mock.calls.some(([, args]) => args.includes("resume"))).toBe(false);
  });

  // @covers FR-01.01
  it("neither resumes nor starts when liveness is unknown", async () => {
    const stop = { next_step: "stop", question: { answer_kind: "resume", question: "failed" }, run_active: null };
    const { res, startRun, spawn } = await resume({}, stop);
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: string }).error).toContain("cannot tell here whether a run is working");
    expect(startRun).not.toHaveBeenCalled();
    expect(spawn.mock.calls.some(([, args]) => args.includes("resume"))).toBe(false);
  });

  // @covers FR-01.01
  it("reads once when the first read fails", async () => {
    const spawn = vi.fn<CliChildSpawnFn>(async () => answer('{"step":"stop","reason":"No record"}', 2));
    const app = createSwStartRouter({ operatorGuard: (_c, next) => next(), getProjectById: () => project as never, spawn, dataDir: "/data", hasEntry: () => true });
    const res = await app.request("/api/external/projects/p1/sw-changes/a-button/continue", { method: "POST" });
    expect([res.status, await res.json()]).toEqual([409, { error: "No record" }]);
    expect(spawn).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.01
  it("continues once when two requests arrive together", async () => {
    let release = () => {};
    const startRun = vi.fn(() => new Promise<{ error: null }>((resolve) => (release = () => resolve({ error: null }))));
    const spawn = vi.fn<CliChildSpawnFn>(async (command) =>
      command === "git"
        ? answer("worktree /p/w\nbranch refs/heads/change/a-button\n")
        : answer(JSON.stringify({ ...change, run_active: false })),
    );
    const app = createSwStartRouter({ operatorGuard: (_c, next) => next(),
      getProjectById: () => project as never, spawn, startRun, adder: { add: vi.fn() },
      changes: { expire: vi.fn(), replace: vi.fn() }, dataDir: "/data", hasEntry: () => true,
    });
    const post = () => app.request("/api/external/projects/p1/sw-changes/a-button/continue", { method: "POST" });
    const first = post();
    const second = await post();
    expect(second.status).toBe(409);
    await vi.waitFor(() => expect(startRun).toHaveBeenCalled());
    release();
    expect((await first).status).toBe(200);
    expect(startRun).toHaveBeenCalledTimes(1);
  });
});

describe("POST .../sw-changes/:changeId/stop", () => {
  const stop = async (current: Record<string, unknown>) => {
    const spawn = vi.fn<CliChildSpawnFn>(async (command, args) => {
      if (command === "git") return answer("worktree /p/w\nbranch refs/heads/change/a-button\n");
      return args.includes("stop")
        ? answer('{"step": "stop-requested", "reason": "The stop takes effect after the current step: x"}')
        : answer(JSON.stringify({ ...change, ...current }));
    });
    const stops = { remember: vi.fn(), forget: vi.fn(), read: vi.fn() };
    const app = createSwStartRouter({ operatorGuard: (_c, next) => next(),
      getProjectById: () => project as never, spawn, stops, adder: { add: vi.fn() },
      changes: { expire: vi.fn(), replace: vi.fn() }, dataDir: "/data", hasEntry: () => true,
    });
    const post = () => app.request("/api/external/projects/p1/sw-changes/a-button/stop", { method: "POST" });
    return { post, spawn, stops };
  };
  const stopped = (spawn: ReturnType<typeof vi.fn>) => spawn.mock.calls.filter(([, args]) => (args as string[]).includes("stop")).length;

  // @covers FR-01.01
  it("answers with sw's sentence and keeps it for the task page", async () => {
    const { post, stops } = await stop({ run_active: true });
    const res = await post();
    expect([res.status, await res.json()]).toEqual([200, { message: "The stop takes effect after the current step: x" }]);
    expect(stops.remember).toHaveBeenCalledWith("/p", "a-button", "The stop takes effect after the current step: x", null);
  });

  // @covers FR-01.01
  it("sends nothing for a change no run works on", async () => {
    const { post, spawn, stops } = await stop({ run_active: false });
    expect((await post()).status).toBe(409);
    expect(stopped(spawn)).toBe(0);
    expect(stops.remember).not.toHaveBeenCalled();
  });

  // @covers FR-01.01
  it("sends one stop when two requests arrive together", async () => {
    const { post, spawn } = await stop({ run_active: true });
    const [first, second] = await Promise.all([post(), post()]);
    expect([first.status, second.status].sort()).toEqual([200, 409]);
    expect(stopped(spawn)).toBe(1);
  });
});

describe("Stop run and Resume sent together", () => {
  // @covers FR-01.01
  it("writes once", async () => {
    const spawn = vi.fn<CliChildSpawnFn>(async (command, args) => {
      if (command === "git") return answer("worktree /p/w\nbranch refs/heads/change/a-button\n");
      return args.includes("stop") ? answer('{"step": "stop-requested", "reason": "later"}') : answer(JSON.stringify({ ...change, run_active: true }));
    });
    const router = createSwStartRouter({ operatorGuard: (_c, next) => next(),
      getProjectById: () => project as never, spawn, adder: { add: vi.fn() },
      changes: { expire: vi.fn(), replace: vi.fn() }, dataDir: "/data", hasEntry: () => true,
    });
    const post = (action: string) => router.request(`/api/external/projects/p1/sw-changes/a-button/${action}`, { method: "POST" });
    const [stop, resume] = await Promise.all([post("stop"), post("continue")]);
    expect([stop.status, resume.status]).toEqual([200, 409]);
    expect(await resume.json()).toEqual({ error: "This change is already being continued or stopped." });
    expect(spawn.mock.calls.filter(([, args]) => (args as string[]).some((a) => a === "stop" || a === "resume" || a === "loop"))).toHaveLength(1);
  });
});

describe("a start from a finding, and a new change that cannot be read", () => {
  const post = (router: ReturnType<typeof createSwStartRouter>, body: object) =>
    router.request("/api/external/projects/p1/sw-changes", { method: "POST", body: JSON.stringify(body) });
  const make = (readable: boolean, refused = false) => {
    const links = { link: vi.fn() };
    const unread = vi.fn();
    const refresh = vi.fn(async () => {});
    const spawn = vi.fn<CliChildSpawnFn>(async (command, args) => {
      if (command === "git") return answer("worktree /p/w\nbranch refs/heads/change/a-button\n");
      if (args.includes("start")) return refused ? answer('{"step": "stop", "reason": "Commit pending changes"}', 2) : answer("");
      return readable ? answer(JSON.stringify({ ...change, steps: [], reviews: [] })) : answer("broken", 1);
    });
    const router = createSwStartRouter({ operatorGuard: (_c, next) => next(),
      getProjectById: () => project as never, spawn, startRun: async () => ({ error: null }), links, unread, refresher: { refresh },
      adder: { add: vi.fn() }, dataDir: "/data", hasEntry: () => true,
    });
    return { router, links, unread, refresh };
  };
  const body = { title: "A button", client: "codex", mode: "guided", findingId: "F-1" };

  // @covers FR-01.01
  it("remembers which change the finding became", async () => {
    const { router, links, unread } = make(true);
    expect((await post(router, body)).status).toBe(201);
    expect(links.link).toHaveBeenCalledWith("p1", "F-1", "a-button");
    expect(unread).not.toHaveBeenCalled();
  });

  // @covers FR-01.01
  it("remembers nothing when sw refuses, and reports a change it cannot read", async () => {
    const refused = make(true, true);
    expect((await post(refused.router, body)).status).toBe(409);
    expect(refused.links.link).not.toHaveBeenCalled();
    const blind = make(false);
    expect((await post(blind.router, body)).status).toBe(201);
    expect(blind.unread).toHaveBeenCalledWith("p1", "a-button");
    expect(blind.refresh).toHaveBeenCalledWith("/p");
  });
});

describe("POST .../sw-changes/:changeId/message", () => {
  const said = "Message recorded for the next author turn";
  const worktree = "worktree /p/w\nbranch refs/heads/change/a-button\n";
  const send = (over: { sw?: ReturnType<typeof answer> & { stderr?: string }; listed?: string; hasEntry?: boolean } = {}) => {
    const spawn = vi.fn<CliChildSpawnFn>(async (command, args) => {
      if (command === "git") return answer(over.listed ?? worktree);
      return args.includes("message") ? (over.sw ?? answer(`${said}\n`)) : answer(JSON.stringify(change));
    });
    const app = createSwStartRouter({ operatorGuard: (_c, next) => next(),
      getProjectById: (id) => (id === "p1" ? (project as never) : undefined),
      spawn, changes: { expire: vi.fn(), replace: vi.fn() }, adder: { add: vi.fn() }, dataDir: "/data", hasEntry: () => over.hasEntry ?? true,
    });
    const post = (body: unknown, changeId = "a-button", id = "p1") =>
      app.request(`/api/external/projects/${id}/sw-changes/${changeId}/message`, { method: "POST", body: JSON.stringify(body) });
    const sent = () => spawn.mock.calls.filter(([, args]) => args.includes("message"));
    return { post, sent, spawn };
  };

  // @covers FR-01.01
  it("hands the text to sw on standard input, in the change's worktree, never in the command", async () => {
    const { post, sent } = send();
    const text = '--mode "x"\nsecond line';
    const res = await post({ text });
    expect([res.status, await res.json()]).toEqual([200, { message: said }]);
    expect(sent()).toHaveLength(1);
    const [, args, options] = sent()[0];
    expect(args).toEqual(["-m", "sw", "message", "a-button"]);
    expect(options).toMatchObject({ cwd: "/p/w", input: text });
  });

  // @covers FR-01.01
  it.each([
    "A run is working on this change; give the message when it is idle",
    "The change is closed for messages",
    "Commit pending changes:\nsrc/a.ts\nsrc/b.ts",
  ])("answers sw's refusal word for word: %s", async (reason) => {
    const { post } = send({ sw: { code: 2, stdout: "", stderr: `${JSON.stringify({ step: "stop", reason })}\n` } });
    const res = await post({ text: "hello" });
    expect([res.status, await res.json()]).toEqual([409, { error: reason }]);
  });

  // @covers FR-01.01
  it("runs nothing for another project, a bad id, a missing sw, a body without text or a missing worktree", async () => {
    const { post, spawn } = send();
    expect((await post({ text: "a" }, "a-button", "other")).status).toBe(404);
    expect((await post({ text: "a" }, "-x")).status).toBe(404);
    expect((await post({})).status).toBe(400);
    expect((await send({ hasEntry: false }).post({ text: "a" })).status).toBe(409);
    expect(spawn).not.toHaveBeenCalled();
    const lost = send({ listed: "" });
    expect((await lost.post({ text: "a" })).status).toBe(409);
    expect(lost.sent()).toHaveLength(0);
  });
});
