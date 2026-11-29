/*
 * spike-server-pty.mts — campaign assistant-sessions, unit S, questions 1, 2, 3, 5.
 *
 * SPIKE PROBE, NOT SHIPPED: nothing imports this file and no npm script or CI
 * job runs it. It boots the REAL embedded-terminal stack of this repo — the
 * production `PtyManager`, `createNodePtySpawnFn` (node-pty + buildSpawnEnv),
 * `createTerminalRoutes` (the real `/api/terminal/:taskId/ws` upgrade and its
 * ws-upgrade-handler), served by @hono/node-server + @hono/node-ws exactly as
 * server/src/index.ts wires them — on a temp port, with an in-memory task
 * store stub instead of sdk-sessions.json (so no operator file is touched).
 *
 * A small control surface under /spike/* lets a probe drive it WITHOUT a
 * browser: spawn a pty and type the shipped launch command into it server-
 * side (what WU 4A1's start route will do), render the screen through
 * @xterm/headless, send keys, list the claude processes, and kill the pty.
 *
 * Usage (from server/):
 *   WEBUI_SPIKE_LIVE=1 node node_modules/tsx/dist/cli.mjs ../scripts/spike-server-pty.mts <port> <logDir>
 * Control (loopback only, every call with the header `x-spike-token: <token printed at start>`):
 *   POST /spike/start   {taskId, cwd, shell?, env?, actionId?, title?, description?, extraFlags?, rawCommand?, typeDelayMs?}
 *   GET  /spike/screen/:taskId          rendered screen text
 *   POST /spike/write   {taskId, data}   raw bytes into the pty (JSON escapes allowed)
 *   GET  /spike/procs                    claude.exe processes (pid, ppid, command line)
 *   POST /spike/kill    {taskId}
 *   POST /spike/shutdown
 */
import { createRequire } from "node:module";
import { readFileSync, appendFileSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { PtyManager, type PtySpawnFn, type ShellKind } from "../server/src/terminal/pty-manager.js";
import { createNodePtySpawnFn, createTerminalRoutes } from "../server/src/terminal/routes.js";
import { buildExternalLaunchCommand } from "../server/src/core/actions-substitute.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const serverDir = path.join(here, "..", "server");
const req = createRequire(path.join(serverDir, "package.json"));
const { Hono } = req("hono");
const { serve } = req("@hono/node-server");
const { createNodeWebSocket } = req("@hono/node-ws");
const { Terminal } = req("@xterm/headless");

// Live claude runs are an explicit opt-in for the spike only (unit S); nothing
// sets this variable for you, and no CI job runs this file.
if (process.env.WEBUI_SPIKE_LIVE !== "1") {
  console.error("refusing to start: set WEBUI_SPIKE_LIVE=1 to run the live spike probe server");
  process.exit(2);
}
// Every /spike/* call must carry this per-run token in a custom header: a
// custom header forces a CORS preflight, so a web page cannot drive the PTY.
const spikeToken = randomUUID();
const port = Number(process.argv[2] ?? 3971);
const logDir = process.argv[3] ?? path.join(here, "..", ".spike-logs");
mkdirSync(logDir, { recursive: true });

interface StubTask { taskId: string; cwd: string; state: string; actionId: string; sessionUuid: string; launchCommand?: string }
const tasks = new Map<string, StubTask>();
const store = {
  get: (id: string) => tasks.get(id),
  patch: (id: string, p: Partial<StubTask>) => { const t = tasks.get(id); if (t) Object.assign(t, p); },
  persist: async () => undefined,
};

// Record every node-pty pid so /spike/procs can name the process tree.
const realSpawn = await createNodePtySpawnFn();
// Keyed by taskId: /spike/start sets `spawningTaskId` just before ptyManager.spawn.
const ptyPids = new Map<string, number>();
let spawningTaskId = "";
const spawnFn: PtySpawnFn = (shell, args, opts) => {
  const h = realSpawn(shell, args, opts) as unknown as { pid: number };
  ptyPids.set(spawningTaskId, h.pid);
  return h as never;
};
const ptyManager = new PtyManager({ spawn: spawnFn, idleTimeoutMs: 60 * 60 * 1000 });

const screens = new Map<string, { term: { write(d: string): void; buffer: { active: { length: number; getLine(i: number): { translateToString(t: boolean): string } | undefined } } }; unsub: () => void }>();
function watchScreen(taskId: string): void {
  const term = new Terminal({ cols: 120, rows: 30, allowProposedApi: true });
  const raw = path.join(logDir, `${taskId}.raw.log`);
  screens.get(taskId)?.unsub();
  const unsub = ptyManager.subscribe(taskId, (d) => { term.write(d); appendFileSync(raw, d); });
  screens.set(taskId, { term, unsub });
}
function screenText(taskId: string): string {
  const s = screens.get(taskId);
  if (!s) return "";
  const b = s.term.buffer.active;
  const lines: string[] = [];
  for (let i = 0; i < b.length; i++) lines.push(b.getLine(i)?.translateToString(true) ?? "");
  return lines.join("\n").replace(/\n+$/, "");
}

function shellForm(kind: ShellKind): "powershell" | "cmd" | "posix" {
  return kind === "pwsh" ? "powershell" : kind;
}

function claudeProcs(): unknown {
  const ps = "Get-CimInstance Win32_Process | Where-Object { $_.Name -in @('claude.exe','node.exe','pwsh.exe','cmd.exe','bash.exe') } | Select-Object ProcessId,ParentProcessId,Name,CommandLine | ConvertTo-Json -Compress";
  const out = execFileSync("powershell.exe", ["-NoProfile", "-Command", ps], { encoding: "utf-8", windowsHide: true, maxBuffer: 32 * 1024 * 1024 });
  const all = JSON.parse(out || "[]") as Array<{ ProcessId: number; ParentProcessId: number; Name: string; CommandLine: string | null }>;
  const roots = new Set(ptyPids.values());
  const inTree = new Set<number>(roots);
  let grew = true;
  while (grew) { grew = false; for (const p of all) if (inTree.has(p.ParentProcessId) && !inTree.has(p.ProcessId)) { inTree.add(p.ProcessId); grew = true; } }
  return {
    ptyRoots: [...ptyPids.entries()],
    tree: all.filter((p) => inTree.has(p.ProcessId)).map((p) => ({ pid: p.ProcessId, ppid: p.ParentProcessId, name: p.Name, cmd: (p.CommandLine ?? "").slice(0, 400) })),
    claudeAnywhereWithResume: all.filter((p) => p.Name === "claude.exe" && / --resume\b/.test(p.CommandLine ?? "")).map((p) => p.ProcessId),
  };
}

const app = new Hono();
const { upgradeWebSocket, injectWebSocket } = createNodeWebSocket({ app });
createTerminalRoutes({ store: store as never, ptyManager, upgradeWebSocket })(app);
app.use("/spike/*", async (c: { req: { header(k: string): string | undefined }; text(t: string, s: number): unknown }, next: () => Promise<void>) => {
  if (c.req.header("x-spike-token") !== spikeToken) return c.text("missing or wrong x-spike-token", 403);
  await next();
});

app.post("/spike/start", async (c: { req: { json(): Promise<Record<string, unknown>> }; json(v: unknown, s?: number): unknown }) => {
  const b = await c.req.json();
  const taskId = String(b.taskId);
  const cwd = String(b.cwd);
  const shell = String(b.shell ?? "pwsh.exe");
  const sessionUuid = randomUUID();
  const actions = JSON.parse(readFileSync(path.join(serverDir, "src", "config", "default-actions.json"), "utf-8"));
  const actionId = String(b.actionId ?? "new-plain");
  const action = actions.actions.find((a: { id: string }) => a.id === actionId);
  if (!b.rawCommand && !action) return c.json({ error: `unknown actionId ${actionId}` }, 400);
  spawningTaskId = taskId;
  const meta = ptyManager.spawn(taskId, { cwd, shell, env: (b.env as Record<string, string>) ?? undefined });
  watchScreen(taskId);
  let command = b.rawCommand as string | undefined;
  if (!command) {
    const forms = buildExternalLaunchCommand({
      template: action.command_template,
      ctx: {
        project: { id: "spike", path: cwd },
        task: { uuid: sessionUuid, title: String(b.title ?? "spike probe"), description: b.description as string | undefined, phase: "build", phase_label: "Build" },
        pluginDirs: [], allowedPhaseIds: new Set(actions.phases.map((p: { id: string }) => p.id)), actionId,
      },
    });
    command = forms[shellForm(meta.shellKind)];
    if (b.extraFlags) command = command.replace(/\bclaude --session-id/, `claude ${String(b.extraFlags)} --session-id`);
  }
  tasks.set(taskId, { taskId, cwd, state: "active", actionId: String(b.actionId ?? "new-plain"), sessionUuid, launchCommand: command });
  // Give the shell a moment to print its prompt, then type the command
  // server-side — no browser, no WebSocket.
  setTimeout(() => ptyManager.write(taskId, `${command}\r`), Number(b.typeDelayMs ?? 1500));
  return c.json({ taskId, sessionUuid, shellKind: meta.shellKind, command, ptyPid: ptyPids.get(taskId) });
});
app.get("/spike/screen/:taskId", (c: { req: { param(k: string): string }; text(t: string): unknown }) => c.text(screenText(c.req.param("taskId"))));
app.post("/spike/write", async (c: { req: { json(): Promise<Record<string, unknown>> }; json(v: unknown): unknown }) => {
  const b = await c.req.json();
  ptyManager.write(String(b.taskId), String(b.data));
  return c.json({ ok: true });
});
app.get("/spike/procs", (c: { json(v: unknown): unknown }) => c.json(claudeProcs()));
app.post("/spike/kill", async (c: { req: { json(): Promise<Record<string, unknown>> }; json(v: unknown): unknown }) => {
  const b = await c.req.json();
  const taskId = String(b.taskId);
  screens.get(taskId)?.unsub();
  screens.delete(taskId);
  await ptyManager.kill(taskId);
  return c.json({ killed: taskId });
});
app.post("/spike/shutdown", (c: { json(v: unknown): unknown }) => {
  ptyManager.killAll();
  setTimeout(() => process.exit(0), 500);
  return c.json({ bye: true });
});

const server = serve({ fetch: app.fetch, port, hostname: "127.0.0.1" }, (info: { port: number }) => {
  console.log(`spike-server-pty listening on http://127.0.0.1:${info.port} (logs: ${logDir})`);
  console.log(`control header: x-spike-token: ${spikeToken}`);
});
injectWebSocket(server);
