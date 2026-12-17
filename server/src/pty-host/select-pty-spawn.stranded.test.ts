import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PtyStrandedError } from "../terminal/pty-create-gate.js";
import type { PtyHandleApi, PtySpawnFn } from "../terminal/pty-manager.js";
import type { HostHandle } from "./host-launcher.js";
import { HostedKeysStore } from "./hosted-keys-store.js";
import type { SessionInfo } from "./protocol.js";
import { selectPtySpawn } from "./select-pty-spawn.js";
import type { HostInspection } from "./stranded-guard.js";

const dirs: string[] = [];
const dataDir = (): string => { const d = fs.mkdtempSync(path.join(os.tmpdir(), "stranded-")); dirs.push(d); return d; };
afterEach(() => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });

const info = (key: string, over: Partial<SessionInfo> = {}): SessionInfo =>
  ({ id: `id-${key}`, pid: 1, kind: "shell", program: "pwsh", cwd: "/", cols: 80, rows: 24, key, ...over });
const handle = (exits?: Array<(e: { exitCode: number }) => void>, kills?: string[]): PtyHandleApi => ({
  onData: () => ({ dispose() {} }),
  onExit: (cb: (e: { exitCode: number }) => void) => { exits?.push(cb); return { dispose() {} }; },
  write() {}, resize() {}, kill: () => { kills?.push("kill"); },
}) as unknown as PtyHandleApi;
const seed = (dir: string, keys: string[]): void => {
  const root = path.join(dir, "pty-host");
  fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(path.join(root, "hosted-keys.json"), JSON.stringify({ v: 1, keys }));
};
const hostJson = (dir: string): void => {
  fs.mkdirSync(path.join(dir, "pty-host"), { recursive: true });
  fs.writeFileSync(path.join(dir, "pty-host", "host.json"), JSON.stringify({ pid: process.pid }));
};
function build(dir: string, over: { enabled?: boolean; keep?: boolean; connect?: () => Promise<HostHandle>; inspect?: () => Promise<HostInspection> } = {}) {
  const inProc: PtySpawnFn = vi.fn(() => handle());
  return {
    inProc,
    choice: selectPtySpawn({
      enabled: over.enabled ?? true, keepSessions: over.keep, dataDir: dir, distDir: "y", log: () => {},
      inProcess: async () => inProc, connectHost: over.connect, inspectHost: over.inspect,
    }),
  };
}
const host = (over: Partial<HostHandle> = {}): HostHandle => ({
  spawn: () => handle(), isDead: () => false, detach() {}, adoptDetached: async () => [], listSessions: async () => [], adoptOne: async () => "refused", ...over,
});

// @covers FR-01.28
describe("selectPtySpawn: the stranded guard", () => {
  it("hosting switched OFF after a keep run: a saved key still refuses a second terminal until the host is gone", async () => {
    const dir = dataDir();
    seed(dir, ["task-1"]);
    let state: HostInspection = { status: "alive", sessions: [info("task-1")] };
    const t = build(dir, { enabled: false, inspect: async () => state });
    const c = await t.choice;
    expect(() => c.spawn("pwsh", [], { cwd: ".", key: "task-1" })).toThrow(PtyStrandedError);
    await expect(c.ensureTerminalAllowed("task-1")).rejects.toBeInstanceOf(PtyStrandedError);
    state = { status: "gone" };
    await c.ensureTerminalAllowed("task-1");
    expect(() => c.spawn("pwsh", [], { cwd: ".", key: "task-1" })).not.toThrow();
    expect(t.inProc).toHaveBeenCalledTimes(1);
    expect(new HostedKeysStore(path.join(dir, "pty-host")).read()).toEqual({ state: "ok", keys: new Set() });
  });

  it("host unusable at boot: the saved keys are refused, other tasks fall back in-process", async () => {
    const dir = dataDir();
    seed(dir, ["task-1"]);
    const t = build(dir, { keep: true, connect: async () => { throw new Error("pty host present but unusable (closed)"); }, inspect: async () => ({ status: "unresolved" }) });
    const c = await t.choice;
    expect(c.hosted).toBe(false);
    expect(() => c.spawn("pwsh", [], { cwd: ".", key: "task-1" })).toThrow(PtyStrandedError);
    expect(() => c.spawn("pwsh", [], { cwd: ".", key: "task-2" })).not.toThrow();
  });

  it("first upgrade (no keys file) with a host process alive and unreachable: every keyed terminal is refused", async () => {
    const dir = dataDir();
    hostJson(dir); // this very process stands in for the host pid
    const t = build(dir, { keep: true, connect: async () => { throw new Error("unusable"); }, inspect: async () => ({ status: "unresolved" }) });
    const c = await t.choice;
    expect(() => c.spawn("pwsh", [], { cwd: ".", key: "any-task" })).toThrow(PtyStrandedError);
  });

  it("no keys file and no host: nothing is refused", async () => {
    const t = build(dataDir(), { keep: true, connect: async () => { throw new Error("unusable"); } });
    const c = await t.choice;
    expect(() => c.spawn("pwsh", [], { cwd: ".", key: "task-1" })).not.toThrow();
  });

  it("keep mode saves the key BEFORE the host sees the spawn, and forgets it on a real exit", async () => {
    const dir = dataDir();
    const exits: Array<(e: { exitCode: number }) => void> = [];
    let onDiskAtSpawn: unknown;
    const h = host({ spawn: () => { onDiskAtSpawn = new HostedKeysStore(path.join(dir, "pty-host")).read(); return handle(exits); } });
    const c = await build(dir, { keep: true, connect: async () => h }).choice;
    c.spawn("pwsh", [], { cwd: ".", key: "task-1" });
    expect(onDiskAtSpawn).toEqual({ state: "ok", keys: new Set(["task-1"]) });
    exits[0]!({ exitCode: 0 });
    expect(new HostedKeysStore(path.join(dir, "pty-host")).read()).toEqual({ state: "ok", keys: new Set() });
  });

  it("a lost link is not an exit: the key stays saved", async () => {
    const dir = dataDir();
    const exits: Array<(e: { exitCode: number }) => void> = [];
    let dead = false;
    const h = host({ isDead: () => dead, spawn: () => handle(exits) });
    const c = await build(dir, { keep: true, connect: async () => h }).choice;
    c.spawn("pwsh", [], { cwd: ".", key: "task-1" });
    dead = true;
    exits[0]!({ exitCode: -1 });
    expect(new HostedKeysStore(path.join(dir, "pty-host")).read()).toEqual({ state: "ok", keys: new Set(["task-1"]) });
  });

  it("after boot adoption the host's own list decides: a held session this server could not take stays refused, an ended one is freed", async () => {
    const dir = dataDir();
    seed(dir, ["adopted", "owned-elsewhere", "ended"]);
    const adoptedPty = handle();
    const h = host({
      adoptDetached: async () => [{ info: info("adopted"), pty: adoptedPty }],
      listSessions: async () => [info("adopted"), info("owned-elsewhere", { owned: true })],
    });
    const c = await build(dir, { keep: true, connect: async () => h }).choice;
    expect(await c.adoptSessions({ adopt: () => ({ taskId: "adopted" }) as never })).toEqual(["adopted"]);
    expect(new HostedKeysStore(path.join(dir, "pty-host")).read()).toEqual({ state: "ok", keys: new Set(["adopted", "owned-elsewhere"]) });
    expect(() => c.spawn("pwsh", [], { cwd: ".", key: "owned-elsewhere" })).toThrow(PtyStrandedError);
    expect(() => c.spawn("pwsh", [], { cwd: ".", key: "ended" })).not.toThrow();
  });

  it("a silent host at boot decides nothing: the saved keys stay refused", async () => {
    const dir = dataDir();
    seed(dir, ["task-1"]);
    const h = host({ listSessions: async () => null });
    const c = await build(dir, { keep: true, connect: async () => h, inspect: async () => ({ status: "unresolved" }) }).choice;
    await c.adoptSessions({ adopt: () => null });
    expect(() => c.spawn("pwsh", [], { cwd: ".", key: "task-1" })).toThrow(PtyStrandedError);
  });

  it("on demand: a detached session the boot pass missed is taken over when its terminal is opened; a task that got a pty meanwhile never kills it", async () => {
    const dir = dataDir();
    seed(dir, ["task-1", "task-2"]);
    const kills: string[] = [];
    const sess = [info("task-1"), info("task-2")];
    const h = host({ listSessions: async () => null, adoptOne: async () => handle(undefined, kills) });
    const adopt = vi.fn()
      .mockReturnValueOnce({ taskId: "task-1" }) // task-1 adopted
      .mockReturnValueOnce(null); // task-2 got a pty of its own meanwhile
    const c = await build(dir, { keep: true, connect: async () => h, inspect: async () => ({ status: "alive", sessions: sess }) }).choice;
    await c.adoptSessions({ adopt: adopt as never }); // silent list: both stay stranded
    await c.ensureTerminalAllowed("task-1");
    expect(adopt).toHaveBeenCalledWith("task-1", expect.anything(), expect.anything());
    await expect(c.ensureTerminalAllowed("task-2")).rejects.toBeInstanceOf(PtyStrandedError);
    expect(kills).toEqual([]);
  });

  it("link lost, then the host is confirmed gone: the key is freed for good and a terminal starts in-process", async () => {
    const dir = dataDir();
    let dead = false;
    const exits: Array<(e: { exitCode: number }) => void> = [];
    const h = host({ isDead: () => dead, spawn: () => handle(exits) });
    const { choice, inProc } = build(dir, { keep: true, connect: async () => h, inspect: async () => ({ status: "gone" }) as HostInspection });
    const spawn = (await choice).spawn;
    spawn("sh", [], { cwd: ".", key: "task-1" });
    dead = true;
    exits[0]!({ exitCode: -1 }); // the link dropped: the session may live on in the host
    expect(() => spawn("sh", [], { cwd: ".", key: "task-1" })).toThrow(PtyStrandedError);
    await (await choice).ensureTerminalAllowed("task-1"); // the host endpoint refuses: gone
    expect(() => spawn("sh", [], { cwd: ".", key: "task-1" })).not.toThrow();
    expect(inProc).toHaveBeenCalledTimes(1);
    expect(new HostedKeysStore(path.join(dir, "pty-host"), () => {}).read().keys ?? []).not.toContain("task-1");
  });
});
