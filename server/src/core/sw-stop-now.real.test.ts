/*
 * "Stop now" in the chat of a 2.0 change against the real Shipwright 2.0 core (core FR-01.11/AC374 and AC375), in a
 * throwaway repository with a stand-in client: a step that works is stopped from the chat, the core records the
 * operator's stop and the step it interrupted, and Resume goes on with that step in the same session, the uncommitted
 * work untouched. The copy of the core lists the capability the chat asks for; the behaviour is the core's own.
 * Runs only where SHIPWRIGHT_SW_CORE names a checkout of the core (read only: its sw.py and tools are copied).
 */
import { realSpawn as realChatSpawn, type ChatChild, type ChatSpawnFn } from "../chat/chat-process.js";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { serve, type ServerType } from "@hono/node-server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ChatManager } from "../chat/chat-manager.js";
import { realSpawn } from "../chat/chat-process.js";
import { createSwChatStop } from "../chat/chat-sw-stop.js";
import { harness } from "../chat/chat-test-deps.js";
import { createSwTurnRoutes } from "../chat/turn-routes.js";
import { createSwContinue } from "../external/sw-start/continue-change.js";
import { swWorktreeCapabilities, swWorktreeKnows } from "./sw-capabilities.js";
import { swOfferedActions } from "./sw-continue.js";
import { swRunFolder } from "./sw-last-run.js";
import { createSwStartRun } from "./sw-runner.js";
import { createSwRunningTurns, swStopKind } from "./sw-stop-now.js";
import { loopbackUrl, swTurnGrants } from "./sw-turn-grants.js";

const CORE = process.env.SHIPWRIGHT_SW_CORE;
const FIXTURE = fileURLToPath(new URL("../test/fixtures/sw-fixture.py", import.meta.url));

// The first turn leaves work behind (one file changed, one staged, one new) and then "works"; a later one only ends.
const CLIENT = `
import json, os, subprocess, sys, time
from pathlib import Path
log = Path(__file__).with_name('client.log')
first = not log.exists()
flag = '--session-id' if '--session-id' in sys.argv else '--resume'
session = sys.argv[sys.argv.index(flag) + 1]
prompt = sys.stdin.readline()
with log.open('a', encoding='utf-8') as out:
    out.write(json.dumps({'flag': flag, 'session': session, 'prompt': prompt}) + '\\n')
print(json.dumps({'type': 'system', 'subtype': 'init', 'session_id': session, 'permissionMode': 'dontAsk', 'model': 'claude-sonnet-5-5'}), flush=True)
if first:
    Path('work-new.txt').write_text('new', encoding='utf-8')
    Path('work-staged.txt').write_text('staged', encoding='utf-8')
    subprocess.run(['git', 'add', 'work-staged.txt'], check=True)
    with open('.gitignore', 'a', encoding='utf-8') as ignored:
        ignored.write('# changed by the step\\n')
    log.with_name('working').write_text('', encoding='utf-8')
    time.sleep(60)
usage = {'input_tokens': 1, 'cache_creation_input_tokens': 0, 'cache_read_input_tokens': 0, 'output_tokens': 1}
print(json.dumps({'type': 'result', 'subtype': 'success', 'is_error': False, 'session_id': session, 'usage': usage}), flush=True)
`;

describe.skipIf(!CORE)("stop now with the real core", () => {
  const root = mkdtempSync(path.join(tmpdir(), "sw-stop-real-"));
  const project = path.join(root, "fx", "project");
  const stubs = path.join(root, "fx", "stubs");
  const copy = path.join(project, ".worktrees", "halt");
  const dataDir = path.join(root, "data");
  const runs = swRunFolder(dataDir, "p", "halt");
  const python = process.platform === "win32" ? "python" : "python3";
  const saved = { PATH: process.env.PATH, runner: process.env.SHIPWRIGHT_SW_TURN_RUNNER };
  const flow = createSwContinue({
    dataDir, startRun: createSwStartRun(), adder: { add: () => undefined }, refresher: { refresh: async () => undefined },
    changes: { expire: () => undefined, replace: () => undefined },
  });
  let server: ServerType | undefined;
  /** The stand-in clients the step's server started: the only processes this test ends itself. */
  const clients: ChatChild[] = [];
  const holdingSpawn: ChatSpawnFn = (file, argv, opts) => {
    const child = realChatSpawn(file, argv, opts);
    clients.push(child);
    return child;
  };

  const run = (args: string[], cwd: string) => {
    const result = spawnSync(python, args, { cwd, encoding: "utf-8", env: process.env, timeout: 120_000 });
    expect(result.status, result.stderr + result.stdout).toBe(0);
    return result.stdout;
  };
  const git = (cwd: string, ...args: string[]) => spawnSync("git", args, { cwd, encoding: "utf-8", timeout: 60_000 }).stdout;
  const clientRuns = () => readFileSync(path.join(stubs, "client.log"), "utf-8").trim().split("\n")
    .map((line) => JSON.parse(line) as { flag: string; session: string; prompt: string });
  const record = () => JSON.parse(readFileSync(path.join(copy, ".shipwright", "changes", "halt", "change.json"), "utf-8")) as Record<string, unknown>;
  const events = () => readFileSync(path.join(copy, ".shipwright", "changes", "halt", "events.jsonl"), "utf-8")
    .trim().split(/\r?\n/).map((line) => JSON.parse(line) as { step: string; effect: string });
  const ended = async (count: number): Promise<string> => {
    for (let i = 0; i < 600; i++) {
      const name = existsSync(runs) ? readdirSync(runs).sort()[count - 1] : undefined;
      if (name && existsSync(path.join(runs, name, "exit.json"))) return readFileSync(path.join(runs, name, "output.log"), "utf-8");
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    throw new Error("the run did not end");
  };

  beforeAll(() => {
    run([FIXTURE, path.join(root, "fx"), CORE!], root);
    const status = path.join(project, "tools", "sw_status.py");
    const source = readFileSync(status, "utf-8");
    expect(source).toContain('"runner-outcome-models", ');
    writeFileSync(status, source.replace('"runner-outcome-models", ', '"runner-outcome-models", "runner-stop-now", '));
    git(project, "commit", "-qam", "A core that lists stop now");
    git(project, "push", "-q", "origin", "main");
    process.env.PATH = `${stubs}${path.delimiter}${saved.PATH}`;
    process.env.SHIPWRIGHT_SW_TURN_RUNNER = "1";
    writeFileSync(path.join(stubs, "hosted.py"), CLIENT);
    run(["-m", "sw", "--client", "claude", "--mode", "guided", "start", "halt", "Change the product"], project);
  }, 120_000);

  afterAll(async () => {
    // The loop is detached: no handle to it. After a failure it is asked to stop the public way, its client is ended
    // here, and its exit record is awaited while the server that hosts the step still answers.
    const open = () => (existsSync(runs) ? readdirSync(runs) : []).filter((name) => !existsSync(path.join(runs, name, "exit.json")));
    if (open().length > 0) {
      spawnSync(python, ["-m", "sw", "stop", "halt", "test cleanup"], { cwd: copy, env: process.env, timeout: 60_000 });
      for (const child of clients) if (child.exitCode === null && child.signalCode === null) child.kill();
      for (let i = 0; i < 150 && open().length > 0; i++) await new Promise((resolve) => setTimeout(resolve, 200));
    }
    server?.close();
    process.env.PATH = saved.PATH;
    if (saved.runner === undefined) delete process.env.SHIPWRIGHT_SW_TURN_RUNNER;
    else process.env.SHIPWRIGHT_SW_TURN_RUNNER = saved.runner;
    rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }, 120_000);

  // @covers FR-01.86
  it("stops the working step from the chat and resumes that step in its session, the work kept", async () => {
    const turns = createSwRunningTurns();
    const h = harness();
    h.deps.spawn = realSpawn;
    h.deps.swSend = { send: async () => null };
    const stored = { id: "p", path: project, settings: { shipwrightVersion: "2.0" } } as never;
    h.deps.swStop = createSwChatStop({ getProjectById: () => stored, flow, turns });
    const manager = new ChatManager(h.deps);
    const interpreter = run(["-c", "import sys; print(sys.executable)"], root).trim();
    const app = createSwTurnRoutes({
      grants: swTurnGrants, manager, turns,
      options: { env: process.env, spawn: holdingSpawn, cli: { file: interpreter, prefix: [path.join(stubs, "hosted.py")] } },
      canStopNow: (grant) => {
        void swWorktreeCapabilities(grant.worktree);
        return () => swWorktreeKnows(grant.worktree, "runner-stop-now");
      },
    });
    const port = await new Promise<number>((resolve) => { server = serve({ fetch: app.fetch, port: 0, hostname: "127.0.0.1" }, (info: AddressInfo) => resolve(info.port)); });
    swTurnGrants.configure(loopbackUrl("127.0.0.1", port));

    await expect(flow.continueChange({ id: "p", path: project }, "halt")).resolves.toEqual({});
    await expect.poll(() => existsSync(path.join(stubs, "working")), { timeout: 60_000 }).toBe(true);
    // As the chat frame judges it: the core records the step of this turn, and it may be stopped at once.
    await expect.poll(async () => swStopKind(await flow.readChange(project, "halt"), turns.get("sw:p:halt")), { timeout: 60_000 }).toBe("now");
    const work = () => git(copy, "status", "--porcelain", "--", "work-new.txt", "work-staged.txt", ".gitignore").split("\n").filter(Boolean).sort();
    const before = work();
    expect(before).toEqual([" M .gitignore", "?? work-new.txt", "A  work-staged.txt"]);

    const page = manager.attach("sw:p:halt", () => undefined);
    await expect(manager.handle("sw:p:halt", { type: "stop" }, page.session)).resolves.toBeNull();

    await ended(1);
    const stopped = await flow.readChange(project, "halt");
    expect(record()).toMatchObject({ stop: "Stopped by the operator in the WebUI", operator_stop: true, interrupted_step: "plan" });
    expect(stopped).toMatchObject({ next_step: "stop", run_active: false });
    expect(swOfferedActions(stopped).swResume).toBe(true);
    expect(events().filter((e) => e.effect === "failed")).toEqual([]);
    expect(clientRuns()).toHaveLength(1);
    expect(work()).toEqual(before);

    await flow.continueChange({ id: "p", path: project }, "halt");
    await ended(2);
    const [first, second] = clientRuns();
    expect(second).toMatchObject({ flag: "--resume", session: first!.session });
    expect(second!.prompt).toContain("Execute only plan for change halt");
    expect(work()).toEqual(before);
    expect(readFileSync(path.join(copy, "work-new.txt"), "utf-8")).toBe("new");
  }, 240_000);
});
