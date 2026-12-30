/* Launching a saved 2.0 draft through the real tasks router and a real store: one `sw start`, and the draft goes. */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { inMemoryDeps, STORE_PATH } from "../_lead-fields-tag-filter-harness.js";
import { SdkSessionsStore } from "../../core/sdk-sessions-store.js";
import { SessionWatcher } from "../../core/session-watcher.js";
import { createTasksRouter } from "../tasks/routes.js";

const calls = vi.hoisted(() => [] as string[][]);
vi.mock("../../core/cli-child-spawn.js", async (original) => ({
  ...(await original<object>()),
  defaultCliChildSpawn: async (command: string, args: string[]) => {
    calls.push(args);
    const stdout =
      command === "git" ? "worktree /p/w\nbranch refs/heads/change/a-button\n"
      : args.includes("start") ? "{}"
      : JSON.stringify({ schema_version: 1, id: "a-button", intent: "A button", next_step: "plan", reason: null, stop: null, open_decisions: [], delivery: null, unavailable: null, steps: [], reviews: [] });
    return { code: 0, stdout, stderr: "" };
  },
}));
vi.mock("../../core/sw-runner.js", async (original) => ({ ...(await original<object>()), createSwStartRun: () => async () => ({ error: null }) }));

let dir: string;
let before: string | undefined;
beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "sw-draft-router-"));
  writeFileSync(path.join(dir, "sw.py"), "");
  before = process.env.SHIPWRIGHT_DATA_DIR;
  process.env.SHIPWRIGHT_DATA_DIR = dir;
  calls.length = 0;
});
afterEach(() => {
  if (before === undefined) delete process.env.SHIPWRIGHT_DATA_DIR;
  else process.env.SHIPWRIGHT_DATA_DIR = before;
  rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
});

async function setup() {
  const store = new SdkSessionsStore(STORE_PATH, inMemoryDeps());
  await store.load();
  const project = { id: "p1", name: "p", path: dir, settings: { shipwrightVersion: "2.0" } };
  const app = createTasksRouter({ operatorGuard: (_c, next) => next(),
    store,
    watcher: new SessionWatcher({ projectsDir: "/fake/projects" }),
    ptyManager: { get: () => undefined },
    getProjectById: () => project as never,
    getKnownProjectIds: () => new Set(["p1"]),
  });
  const post = (url: string, body: unknown) => app.request(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const created = (await (await post("/api/external/tasks", { title: "A button", projectId: "p1", actionId: "new-iterate" })).json()) as { task: { taskId: string } };
  const id = created.task.taskId;
  return { store, id, launch: () => post("/api/external/projects/p1/sw-changes", { draftTaskId: id }) };
}
const starts = () => calls.filter((args) => args.includes("start")).length;

describe("launching a saved draft through the tasks router", () => {
  // @covers FR-01.01
  it("two posts at once give one sw start, and the draft is gone", async () => {
    const { store, id, launch } = await setup();
    const answers = await Promise.all([launch(), launch()]);
    expect(answers.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(starts()).toBe(1);
    expect(store.get(id)).toBeUndefined();
  });

  // @covers FR-01.01
  it("a draft that cannot be deleted is logged and named in the answer", async () => {
    const { store, id, launch } = await setup();
    vi.spyOn(store, "delete").mockReturnValueOnce(false);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const res = await launch();
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ changeId: "a-button", error: "The change a-button started, but its draft could not be removed. Delete the draft by hand." });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining(`draft ${id} not removed after a-button started`));
    expect(store.get(id)).toBeDefined();
  });
});

// @covers FR-01.01
describe("tags, area and \"blocked by\" of a task", () => {
  const long = { tags: ["a".repeat(101)] };
  const words = "A tag is too long: at most 100 characters.";
  const router = async (version: "1.0" | "2.0") => {
    const store = new SdkSessionsStore(STORE_PATH, inMemoryDeps());
    await store.load();
    const project = { id: "p1", name: "p", path: dir, settings: { shipwrightVersion: version } };
    const app = createTasksRouter({
      store, watcher: new SessionWatcher({ projectsDir: "/fake/projects" }), ptyManager: { get: () => undefined },
      getProjectById: () => project as never, getKnownProjectIds: () => new Set(["p1"]),
    });
    const send = (method: string, url: string, body: object) =>
      app.request(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const create = (extra: object) => send("POST", "/api/external/tasks", { title: "A button", projectId: "p1", actionId: "new-iterate", ...extra });
    return { store, send, create };
  };

  it("are refused in words on a 2.0 task, when it is created and when it is edited", async () => {
    const { store, send, create } = await router("2.0");
    const refused = await create(long);
    expect([refused.status, await refused.json()]).toEqual([400, { error: words, detail: words }]);
    expect(store.list()).toEqual([]);
    const id = ((await (await create({ tags: ["a"] })).json()) as { task: { taskId: string } }).task.taskId;
    const edit = await send("PATCH", `/api/external/tasks/${id}`, long);
    expect([edit.status, await edit.json()]).toEqual([400, { error: words, detail: words }]);
    expect(store.get(id)?.tags).toEqual(["a"]);
  });

  it("keep today's rules on a 1.0 task", async () => {
    const { send, create } = await router("1.0");
    const made = await create(long);
    expect(made.status).toBeLessThan(300);
    const id = ((await made.json()) as { task: { taskId: string } }).task.taskId;
    expect((await send("PATCH", `/api/external/tasks/${id}`, long)).status).toBe(200);
  });
});
