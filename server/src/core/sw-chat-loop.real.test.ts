/*
 * The chat loop against the real Shipwright 2.0 core, in a throwaway repository with stand-in clients first on PATH:
 * message, waiting list, the loop a message starts, turn output, the restart on exit code 6 and the model a hosted
 * step reports to the core. Runs only where
 * SHIPWRIGHT_SW_CORE names a checkout of the core (read only: its sw.py and tools are copied).
 */
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ChatManager } from "../chat/chat-manager.js";
import { realSpawn } from "../chat/chat-process.js";
import { harness } from "../chat/chat-test-deps.js";
import { createSwTurnRoutes } from "../chat/turn-routes.js";
import { createSwContinue } from "../external/sw-start/continue-change.js";
import { defaultCliChildSpawn, type CliChildSpawnFn } from "./cli-child-spawn.js";
import { swKnownStepModelCapabilities, swRequireCapability, swStepModelCapabilities } from "./sw-capabilities.js";
import { swRunFolder } from "./sw-last-run.js";
import { sendSwMessage, swMessageKey } from "./sw-message.js";
import { startSwChange } from "./sw-start.js";
import { createSwStartRun } from "./sw-runner.js";
import { createSwStatusReader } from "./sw-status-reader.js";
import { loopbackUrl, swTurnGrants } from "./sw-turn-grants.js";
import { createSwTurnReader } from "./sw-turns.js";
import { swWaitingMessages } from "./sw-waiting.js";

type RealEvent = { effect: string; model?: string };
const CORE = process.env.SHIPWRIGHT_SW_CORE;
const FIXTURE = fileURLToPath(new URL("../test/fixtures/sw-fixture.py", import.meta.url));

describe.skipIf(!CORE)("the chat loop with the real core", () => {
  const root = mkdtempSync(path.join(tmpdir(), "sw-loop-real-"));
  const project = path.join(root, "fx", "project");
  const stubs = path.join(root, "fx", "stubs");
  const worktree = path.join(project, ".worktrees", "fixture");
  const saved = process.env.PATH;
  const python = process.platform === "win32" ? "python" : "python3";
  const dataDir = path.join(root, "data");
  const runs = swRunFolder(dataDir, "p", "fixture");
  const flow = createSwContinue({
    dataDir, startRun: createSwStartRun(), adder: { add: () => undefined }, refresher: { refresh: async () => undefined },
    changes: { expire: () => undefined, replace: () => undefined },
  });
  const run = (args: string[], cwd: string) => {
    const result = spawnSync(python, args, { cwd, encoding: "utf-8", env: process.env, timeout: 120_000 });
    expect(result.status, result.stderr + result.stdout).toBe(0);
    return result.stdout;
  };
  const ended = async (count: number, dir = runs): Promise<{ code: number; log: string }> => {
    for (let i = 0; i < 600; i++) {
      const names = existsSync(dir) ? readdirSync(dir).sort() : [];
      const folder = names.length >= count ? path.join(dir, names[count - 1]!) : null;
      if (folder && existsSync(path.join(folder, "exit.json"))) {
        const { code } = JSON.parse(readFileSync(path.join(folder, "exit.json"), "utf-8")) as { code: number };
        return { code, log: readFileSync(path.join(folder, "output.log"), "utf-8") };
      }
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    throw new Error("the run did not end");
  };

  beforeAll(() => {
    run([FIXTURE, path.join(root, "fx"), CORE!], root);
    process.env.PATH = `${stubs}${path.delimiter}${saved}`;
    run(["-m", "sw", "--client", "claude", "--mode", "guided", "start", "fixture", "Change the product"], project);
  }, 120_000);
  afterAll(() => {
    process.env.PATH = saved;
    rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });

  it("lists a message as waiting, starts the loop for it and stops listing it once a turn took it", async () => {
    const id = await sendSwMessage(project, "fixture", "hello there");
    expect(id).toMatch(/^[0-9a-f]{32}$/);
    const before = await flow.readChange(project, "fixture");
    expect(before.run_active).toBe(false);
    expect(swWaitingMessages(before.waiting_messages)).toMatchObject([{ messageId: id, text: "hello there", time: expect.any(Number) }]);

    await flow.wake({ id: "p", path: project }, "fixture");
    await ended(1);
    expect(swWaitingMessages((await flow.readChange(project, "fixture")).waiting_messages)).toEqual([]);
    const turns = createSwTurnReader();
    turns.read(project, "fixture", false);
    await expect.poll(() => turns.read(project, "fixture", false).entries, { timeout: 30_000 })
      .toContainEqual(expect.objectContaining({ kind: "operator_message", messageId: id }));
    // The turn took it: given again under its identifier, it starts no further loop.
    await flow.wake({ id: "p", path: project }, "fixture", [id!]);
    expect(readdirSync(runs)).toHaveLength(1);
    expect(existsSync(path.join(worktree, "sw.py"))).toBe(true);
  }, 180_000);

  it("records one message however often it is given under one identifier, also when the first answer is cut off", async () => {
    run(["-m", "sw", "--client", "claude", "--mode", "guided", "start", "repeated", "Change it once more"], project);
    const key = randomBytes(16).toString("hex");
    let answers = 0;
    // The real command runs and records; the first answer is then reported as cut off.
    const lossy: CliChildSpawnFn = async (bin, args, options) => {
      const result = await defaultCliChildSpawn(bin, args, options);
      return args.includes("message") && ++answers === 1 ? { ...result, code: 1, spawnError: "timeout" } : result;
    };
    await expect(sendSwMessage(project, "repeated", "only once", lossy, key)).resolves.toBe(key);
    expect(answers).toBe(2);
    await expect(sendSwMessage(project, "repeated", "other words", defaultCliChildSpawn, key)).resolves.toBe(key);
    expect(swWaitingMessages((await flow.readChange(project, "repeated")).waiting_messages))
      .toMatchObject([{ messageId: key, text: "only once" }]);
  }, 180_000);

  it("records a chat message once when a restarted server sends it again under its client id", async () => {
    run(["-m", "sw", "--client", "claude", "--mode", "guided", "start", "resent", "Change it after a restart"], project);
    const key = swMessageKey("sw:p:resent", "client-1");
    await sendSwMessage(project, "resent", "once", defaultCliChildSpawn, key);
    await sendSwMessage(project, "resent", "once", defaultCliChildSpawn, swMessageKey("sw:p:resent", "client-1"));
    expect(swWaitingMessages((await flow.readChange(project, "resent")).waiting_messages))
      .toMatchObject([{ messageId: key, text: "once" }]);
  }, 180_000);

  it("starts a bug fix with sw start --fix, which the status says", async () => {
    await startSwChange(project, swRunFolder(dataDir, "p", "repair"), "repair",
      { title: "Repair the product", description: "", client: "claude", mode: "guided", fix: true }, { startRun: async () => ({ error: null }), statusReader: createSwStatusReader() });
    const change = (await flow.readChange(project, "repair")) as { fix?: unknown; intent?: unknown };
    expect(change).toMatchObject({ fix: true, intent: "Repair the product" });
  }, 180_000);

  // Each on a change of its own: the first one has a failed step behind it. The stub's plan step advances and changes
  // Shipwright's own code. A guided loop then ends itself with 4 (FR-01.11); the runner's own turning of a guided
  // 6 into 4 needs code that differs before the first step, which sw-runner.test.ts covers with a stand-in command.
  const changedCode = async (name: string, mode: string) => {
    run(["-m", "sw", "--client", "claude", "--mode", mode, "start", name, "Change it again"], project);
    writeFileSync(path.join(stubs, "touch-code"), "");
    await sendSwMessage(project, name, "again");
    await flow.wake({ id: "p", path: project }, name);
    const result = await ended(1, swRunFolder(dataDir, "p", name));
    const lines = result.log.trim().split("\n").flatMap((line) => (line.startsWith("{") ? [JSON.parse(line) as { step: string; reason: string }] : []));
    const turns = readFileSync(path.join(stubs, "turns"), "utf-8").split(/\r?\n/).filter((turn) => turn === name).length;
    return { ...result, lines, turns };
  };

  it("passes the core's exit 4 on for a guided change whose step changed Shipwright's own code", async () => {
    const { code, log, lines, turns } = await changedCode("second", "guided");
    expect(code).toBe(4);
    expect(lines).toContainEqual({ step: "plan", reason: "verified" });
    expect(log).not.toContain("start the loop again");
    // The last line is the core's report of what comes next; one author turn, one run.
    expect(JSON.parse(log.trim().split("\n").at(-1)!)).toMatchObject({ step: "fix" });
    expect(turns).toBe(1);
    expect(readdirSync(swRunFolder(dataDir, "p", "second"))).toHaveLength(1);
  }, 180_000);

  it("starts an autonomous change's loop again when Shipwright's own code changed in it", async () => {
    const { code, lines } = await changedCode("third", "autonomous");
    expect(lines).toContainEqual({ step: "restart", reason: "Shipwright's own code changed; start the loop again" });
    expect(lines.at(-1)!.step).not.toBe("restart");
    expect(code).not.toBe(6);
  }, 180_000);

  /** A copy of the core stops listing a capability; committed, so its HEAD says so. */
  const unlist = (copy: string, capability = "runner-outcome-models") => {
    const file = path.join(copy, "tools", "sw_status.py");
    const source = readFileSync(file, "utf-8");
    expect(source).toContain(`"${capability}", `);
    writeFileSync(file, source.replace(`"${capability}", `, ""));
    run(["-c", "import subprocess; subprocess.run(['git', 'commit', '-qam', 'Core without the capability'], check=True)"], copy);
    return () => {
      writeFileSync(file, source);
      run(["-c", "import subprocess; subprocess.run(['git', 'commit', '-qam', 'Core with the capability'], check=True)"], copy);
    };
  };

  /** One hosted step whose client also runs a second model; what the core recorded and what the loop printed. */
  const switched = async (name: string, prepare: (copy: string) => void = () => undefined, ending: "second" | "hang" | "held" = "second", during: (events: () => RealEvent[]) => Promise<void> = async () => {}) => {
    run(["-m", "sw", "--client", "claude", "--mode", "guided", "start", name, "Change it on the chat engine"], project);
    const copy = path.join(project, ".worktrees", name);
    prepare(copy);
    const client = path.join(stubs, "hosted.py");
    writeFileSync(client, [
      "import json, sys",
      "session = sys.argv[sys.argv.index('--session-id') + 1]",
      "sys.stdin.readline()",
      "print(json.dumps({'type': 'system', 'subtype': 'init', 'session_id': session, 'permissionMode': 'dontAsk', 'model': 'claude-sonnet-5-5'}), flush=True)",
      "import time; time.sleep(10)", // the capability read of this copy is over by then
      ending === "hang" ? "time.sleep(600)"
        : "print(json.dumps({'type': 'assistant', 'session_id': session, 'message': {'model': 'claude-opus-5-5', 'content': [{'type': 'text', 'text': 'ok'}]}}), flush=True)",
      // "held": the step stays without a result until the test lets go, a minute and a half at most.
      ...(ending === "held" ? ["import os", `for _ in range(900):\n    if os.path.exists(${JSON.stringify(path.join(stubs, "let-go"))}): break\n    time.sleep(0.1)`] : []),
      "usage = {'input_tokens': 1, 'cache_creation_input_tokens': 0, 'cache_read_input_tokens': 0, 'output_tokens': 1}",
      "print(json.dumps({'type': 'result', 'subtype': 'success', 'is_error': False, 'session_id': session, 'usage': usage}), flush=True)",
    ].join("\n"));
    const h = harness();
    h.deps.spawn = realSpawn;
    const interpreter = run(["-c", "import sys; print(sys.executable)"], root).trim();
    const app = createSwTurnRoutes({
      grants: swTurnGrants, manager: new ChatManager(h.deps), options: { env: process.env, cli: { file: interpreter, prefix: [client] } },
      // As the server wires it: asked of the core in the grant's working copy.
      modelCapabilities: (grant) => swStepModelCapabilities(grant.worktree),
      knownModelCapabilities: (grant) => swKnownStepModelCapabilities(grant.worktree),
    });
    // The outcome line of each step, as the runner program is sent it.
    const replies: Promise<string>[] = [];
    const recorded = async (...args: Parameters<typeof app.fetch>) => {
      const res = await app.fetch(...args);
      if (res.headers.get("x-sw-turn-id")) replies.push(res.clone().text());
      return res;
    };
    let server!: ReturnType<typeof serve>;
    const port = await new Promise<number>((resolve) => { server = serve({ fetch: recorded, port: 0, hostname: "127.0.0.1" }, (info: AddressInfo) => resolve(info.port)); });
    const setting = process.env.SHIPWRIGHT_SW_TURN_RUNNER;
    process.env.SHIPWRIGHT_SW_TURN_RUNNER = "1";
    swTurnGrants.configure(loopbackUrl("127.0.0.1", port));
    try {
      await flow.wake({ id: "p", path: project }, name);
      const file = path.join(copy, ".shipwright", "changes", name, "events.jsonl");
      // Read while the loop writes: a line not yet ended is left out.
      const events = () => (existsSync(file) ? readFileSync(file, "utf-8").split("\n").slice(0, -1).map((line) => JSON.parse(line) as RealEvent) : []);
      await during(events);
      const { log } = await ended(1, swRunFolder(dataDir, "p", name));
      const models = (effect: string) => events().filter((event) => event.effect === effect).map((event) => event.model);
      const outcomes = (await Promise.all(replies)).map((reply) => JSON.parse(reply.trim().split("\n").at(-1)!) as Record<string, unknown>);
      return { log, outcomes, started: models("runner-started"), named: models("runner-outcome-model"), atOnce: models("runner-model") };
    } finally {
      if (setting === undefined) delete process.env.SHIPWRIGHT_SW_TURN_RUNNER;
      else process.env.SHIPWRIGHT_SW_TURN_RUNNER = setting;
      server.close();
    }
  };

  /** Whether the core in this copy refuses `model` as the change's reviewer, by its own review route. */
  const barred = (name: string, model: string) => run(["-c", [
    "import sys; from sw import Change; from tools import sw_reviewer as r",
    "r.review_model_setting = lambda author, step: (sys.argv[2], 'stub')",
    "try:\n r.review_route(Change(sys.argv[1]), 'review-code'); print('allowed')\nexcept ValueError:\n print('barred')",
  ].join("\n"), name, model], path.join(project, ".worktrees", name)).trim() === "barred";

  // Last: the turn port stays configured for the loops that follow it.
  it("has the core record a second model while the step still runs, without an outcome", async () => {
    const letGo = path.join(stubs, "let-go");
    rmSync(letGo, { force: true });
    try {
      const { started } = await switched("held", undefined, "held", async (events) => {
        const of = (effect: string) => events().filter((event) => event.effect === effect).map((event) => event.model);
        await expect.poll(() => of("runner-model"), { timeout: 60_000 }).toEqual(["opus"]);
        expect(of("runner-outcome-model")).toEqual([]);
        expect(existsSync(path.join(swRunFolder(dataDir, "p", "held"), readdirSync(swRunFolder(dataDir, "p", "held"))[0]!, "exit.json"))).toBe(false);
        expect([barred("held", "sonnet"), barred("held", "opus"), barred("held", "haiku")]).toEqual([true, true, false]);
        writeFileSync(letGo, "");
      });
      expect(started).toContain("sonnet");
    } finally {
      writeFileSync(letGo, "");
    }
  }, 180_000);

  it("goes on with a second model, which the core records at once and in the outcome", async () => {
    const { started, named, atOnce, outcomes } = await switched("hosted");
    expect(outcomes[0]).toMatchObject({ type: "outcome", ok: true, failure: null, models: ["sonnet", "opus"] });
    expect(started).toContain("sonnet");
    expect(atOnce).toContain("opus");
    expect(named.slice(0, 2)).toEqual(["sonnet", "opus"]);
  }, 180_000);

  it("stops at a second model where the core takes it only in the outcome, which the core records and bars", async () => {
    const { log, named, atOnce } = await switched("no-model-lines", (copy) => { unlist(copy, "runner-model-lines"); });
    expect(atOnce).toEqual([]);
    expect(log).toContain("Claude runner turn failed");
    expect(named).toEqual(["sonnet", "opus"]);
    expect([barred("no-model-lines", "sonnet"), barred("no-model-lines", "opus"), barred("no-model-lines", "haiku")]).toEqual([true, true, false]);
  }, 180_000);

  it("ends a hanging step before the core's deadline, so the core still records its outcome", async () => {
    const { log, named } = await switched("hanging", (copy) => {
      // A turn of 40 s: the server ends it after 20 s.
      const file = path.join(copy, ".shipwright", "config.json");
      const config = JSON.parse(readFileSync(file, "utf-8")) as { loop: Record<string, unknown> };
      config.loop.turn_seconds = 40;
      writeFileSync(file, JSON.stringify(config));
      run(["-c", "import subprocess; subprocess.run(['git', 'commit', '-qam', 'A short turn'], check=True)"], copy);
    }, "hang");
    expect(log).not.toContain("turn timed out");
    expect(named).toEqual(["sonnet"]);
  }, 180_000);

  it("stops a second model where the working copy's core lacks the capability, whatever the project's has", async () => {
    await expect(swRequireCapability(project, "runner-outcome-models", createSwStatusReader())).resolves.toMatchObject({ listed: true });
    const { log, named } = await switched("older-copy", (copy) => { unlist(copy); });
    expect(named).toEqual([]);
    expect(log).toContain("Claude runner turn failed");
  }, 180_000);

  it("names both where only the working copy's core has the capability", async () => {
    let restore!: () => void;
    const { named } = await switched("newer-copy", (copy) => {
      // The project's core loses it after this change branched.
      restore = unlist(project);
      expect(readFileSync(path.join(copy, "tools", "sw_status.py"), "utf-8")).toContain("runner-outcome-models");
    });
    restore();
    expect(named.slice(0, 2)).toEqual(["sonnet", "opus"]);
  }, 180_000);
});
