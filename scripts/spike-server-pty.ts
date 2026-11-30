/*
 * spike-server-pty.ts — campaign assistant-sessions, unit S, questions 1, 2, 3, 5.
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
 *   WEBUI_SPIKE_LIVE=1 node node_modules/tsx/dist/cli.mjs ../scripts/spike-server-pty.ts <port> [logDir]
 *   (logDir defaults to a fresh folder under os.tmpdir(), never inside the repo)
 * Control (loopback only, every call with the header `x-spike-token: <token printed at start>`):
 *   POST /spike/start   {taskId, cwd, shell?, env?, actionId?, title?, description?, typeDelayMs?}
 *     The typed command is ALWAYS the shipped template of `actionId`, built by
 *     buildExternalLaunchCommand; no caller-supplied command text or flags.
 *     shell: one of SHELLS below; env: only the keys in ENV_KEYS below; cwd an
 *     existing absolute directory and title/description from a quote-free set.
 *   Boundary: loopback + the per-run token on every route, the /ws upgrade included.
 *   GET  /spike/screen/:taskId          rendered screen text
 *   POST /spike/write   {taskId, key} | {taskId, text}   a named key (KEYS below), a digit, or printable text (text only while claude runs)
 *   GET  /spike/procs                    claude.exe processes (pid, ppid, command line)
 *   POST /spike/kill    {taskId}
 *   POST /spike/shutdown
 */
import { createRequire } from "node:module";
import { readFileSync, appendFileSync, mkdirSync, mkdtempSync, existsSync, statSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import type { PtySpawnFn, ShellKind } from "../server/src/terminal/pty-manager.js";

// scripts/ has no package.json, so tsx loads this .ts file as CommonJS: no
// top-level await, and the server modules (an ES-module package) are loaded
// with a dynamic import() so tsx resolves them as ESM, as the server runs them.
async function main(): Promise<void> {
  const { PtyManager } = await import("../server/src/terminal/pty-manager.js");
  const { createNodePtySpawnFn, createTerminalRoutes } = await import("../server/src/terminal/routes.js");
  const { buildExternalLaunchCommand } = await import("../server/src/core/actions-substitute.js");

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
  // Raw PTY logs hold real session output: keep them out of the repo by default.
  const logDir = process.argv[3] ?? mkdtempSync(path.join(os.tmpdir(), "spike-server-pty-"));
  mkdirSync(logDir, { recursive: true });

  // Security boundary: loopback + the per-run token on every route, including
  // the real /ws upgrade (whose data frames, as in the product, reach the PTY).
  // The allowlists below only narrow the inputs: /spike/start types the shipped
  // template of an actionId with quote-free values, and /spike/write accepts
  // input only while claude runs in that task's PTY.
  const SHELLS = new Set(["pwsh.exe", "powershell.exe", "cmd.exe", "bash.exe"]);
  const ENV_KEYS = new Set([
    "LEADWRIGHT_NO_SESSION_HOOK", "LEADWRIGHT_ASSISTANT", "LEADWRIGHT_TASK_ID",
    "LEADWRIGHT_CLI", "LEADWRIGHT_LEADS_ROOT", "LEADWRIGHT_CONFIG",
  ]);
  const ENV_VALUE = /^[\w.:\\/ -]{0,512}$/;
  const KEYS: Record<string, string> = {
    enter: "\r", esc: "\x1b", tab: "\t", space: " ", backspace: "\x7f",
    up: "\x1b[A", down: "\x1b[B", right: "\x1b[C", left: "\x1b[D",
  };
  const PRINTABLE = /^[\x20-\x7e]{1,200}$/;
  const START_KEYS = new Set(["taskId", "cwd", "shell", "env", "actionId", "title", "description", "typeDelayMs"]);
  const ID = /^[\w-]{1,64}$/;
  // Starts with a letter or digit, so a value can never be read as a CLI flag.
  const SAFE_TEXT = /^(?:[A-Za-z0-9][A-Za-z0-9 .,:_-]{0,199})?$/;
  // An absolute Windows path without quotes or shell metacharacters.
  const SAFE_CWD = /^[A-Za-z]:[\\/][A-Za-z0-9 ._\\/-]{0,240}$/;

  function pickEnv(raw: unknown): Record<string, string> | string {
    if (raw === undefined) return {};
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return "env must be an object";
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (!ENV_KEYS.has(k)) return `env key ${k} is not allowed (allowed: ${[...ENV_KEYS].join(", ")})`;
      if (typeof v !== "string" || !ENV_VALUE.test(v)) return `env value for ${k} must be a plain string`;
      out[k] = v;
    }
    return out;
  }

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
    if (spawningTaskId) ptyPids.set(spawningTaskId, h.pid);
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

  function claudeProcs(onlyTaskId?: string): unknown {
    const ps = "Get-CimInstance Win32_Process | Where-Object { $_.Name -in @('claude.exe','node.exe','pwsh.exe','cmd.exe','bash.exe') } | Select-Object ProcessId,ParentProcessId,Name,CommandLine | ConvertTo-Json -Compress";
    const out = execFileSync("powershell.exe", ["-NoProfile", "-Command", ps], { encoding: "utf-8", windowsHide: true, maxBuffer: 32 * 1024 * 1024 });
    const all = JSON.parse(out || "[]") as Array<{ ProcessId: number; ParentProcessId: number; Name: string; CommandLine: string | null }>;
    const rootPid = onlyTaskId === undefined ? undefined : ptyPids.get(onlyTaskId);
    const roots = new Set(onlyTaskId === undefined ? ptyPids.values() : rootPid === undefined ? [] : [rootPid]);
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
  // The per-run token guards EVERY route, the real /ws upgrade included (registered first).
  app.use("*", async (c: { req: { header(k: string): string | undefined }; text(t: string, s: number): unknown }, next: () => Promise<void>) => {
    if (c.req.header("x-spike-token") !== spikeToken) return c.text("missing or wrong x-spike-token", 403);
    await next();
  });
  createTerminalRoutes({ store: store as never, ptyManager, upgradeWebSocket })(app);

  app.post("/spike/start", async (c: { req: { json(): Promise<Record<string, unknown>> }; json(v: unknown, s?: number): unknown }) => {
    const b = await c.req.json();
    const unknown = Object.keys(b).filter((k) => !START_KEYS.has(k));
    if (unknown.length) return c.json({ error: `unknown field(s): ${unknown.join(", ")}` }, 400);
    const taskId = String(b.taskId);
    if (!ID.test(taskId)) return c.json({ error: "taskId must match [A-Za-z0-9_-]{1,64}" }, 400);
    if (tasks.has(taskId)) return c.json({ error: "task already started; kill it first" }, 409);
    const delay = b.typeDelayMs === undefined ? 1500 : Number(b.typeDelayMs);
    if (!Number.isInteger(delay) || delay < 0 || delay > 10000) return c.json({ error: "typeDelayMs must be an integer 0-10000" }, 400);
    const cwd = typeof b.cwd === "string" ? b.cwd : "";
    if (!SAFE_CWD.test(cwd) || !existsSync(cwd) || !statSync(cwd).isDirectory()) return c.json({ error: "cwd must be an existing absolute directory without quotes or shell metacharacters" }, 400);
    const title = b.title === undefined ? "spike probe" : String(b.title);
    const description = b.description === undefined ? undefined : String(b.description);
    if (!SAFE_TEXT.test(title) || (description !== undefined && !SAFE_TEXT.test(description))) return c.json({ error: "title and description must start with a letter or digit and match [A-Za-z0-9 .,:_-]{0,200}" }, 400);
    const shell = String(b.shell ?? "pwsh.exe");
    if (!SHELLS.has(shell)) return c.json({ error: `shell must be one of ${[...SHELLS].join(", ")}` }, 400);
    const env = pickEnv(b.env);
    if (typeof env === "string") return c.json({ error: env }, 400);
    const sessionUuid = randomUUID();
    const actions = JSON.parse(readFileSync(path.join(serverDir, "src", "config", "default-actions.json"), "utf-8"));
    const actionId = String(b.actionId ?? "new-plain");
    const action = actions.actions.find((a: { id: string }) => a.id === actionId);
    if (!action) return c.json({ error: `unknown actionId ${actionId}` }, 400);
    // Build every shell form BEFORE spawning, so a template error leaves no PTY behind.
    const forms = buildExternalLaunchCommand({
      template: action.command_template,
      ctx: {
        project: { id: "spike", path: cwd },
        task: { uuid: sessionUuid, title, description, phase: "build", phase_label: "Build" },
        pluginDirs: [], allowedPhaseIds: new Set(actions.phases.map((p: { id: string }) => p.id)), actionId,
      },
    });
    spawningTaskId = taskId;
    // ptyManager.spawn() is the in-house pty API; `shell` is a whitelisted shell
    // binary NAME (SHELLS above, re-checked by PtyManager's ADR-067 basename
    // allowlist), NOT child_process({shell:true}). Semgrep false positive, same
    // suppression as server/src/terminal/routes.ts.
    // nosemgrep: javascript.lang.security.audit.spawn-shell-true.spawn-shell-true
    const meta = ptyManager.spawn(taskId, { cwd, shell, env });
    spawningTaskId = "";
    watchScreen(taskId);
    const command = forms[shellForm(meta.shellKind)];
    const spawnedPid = ptyPids.get(taskId);
    tasks.set(taskId, { taskId, cwd, state: "active", actionId, sessionUuid, launchCommand: command });
    // Give the shell a moment to print its prompt, then type the command
    // server-side - no browser, no WebSocket.
    setTimeout(() => { if (ptyPids.get(taskId) === spawnedPid) ptyManager.write(taskId, `${command}\r`); }, delay);
    return c.json({ taskId, sessionUuid, shellKind: meta.shellKind, command, ptyPid: ptyPids.get(taskId) });
  });
  app.get("/spike/screen/:taskId", (c: { req: { param(k: string): string }; text(t: string): unknown }) => c.text(screenText(c.req.param("taskId"))));
  app.post("/spike/write", async (c: { req: { json(): Promise<Record<string, unknown>> }; json(v: unknown, s?: number): unknown }) => {
    const b = await c.req.json();
    const taskId = String(b.taskId);
    if (!ID.test(taskId)) return c.json({ error: "taskId must match [A-Za-z0-9_-]{1,64}" }, 400);
    // Every input only while claude runs in THIS task's PTY (menus, prompts), so
    // nothing reaches a bare shell (or its history) through this route. A narrowing,
    // not a boundary: claude can exit between this check and the write.
    const tree = (claudeProcs(taskId) as { tree: Array<{ name: string }> }).tree;
    if (!tree.some((p) => p.name === "claude.exe")) return c.json({ error: "input is accepted only while claude.exe runs in this task's PTY" }, 409);
    let data: string;
    if (typeof b.key === "string" && Object.hasOwn(KEYS, b.key)) data = KEYS[b.key];
    else if (typeof b.key === "string" && /^[0-9]$/.test(b.key)) data = b.key;
    else if (typeof b.text === "string" && PRINTABLE.test(b.text)) {
      // No Claude Code bash mode ('!') or slash commands through free text.
      if (/^[!/]/.test(b.text)) return c.json({ error: "text must not start with ! or /" }, 400);
      data = b.text;
    }
    else return c.json({ error: `send {key: ${Object.keys(KEYS).join("|")}|0-9} or {text: printable ASCII, max 200}` }, 400);
    ptyManager.write(taskId, data);
    return c.json({ ok: true });
  });
  app.get("/spike/procs", (c: { json(v: unknown): unknown }) => c.json(claudeProcs()));
  app.post("/spike/kill", async (c: { req: { json(): Promise<Record<string, unknown>> }; json(v: unknown): unknown }) => {
    const b = await c.req.json();
    const taskId = String(b.taskId);
    screens.get(taskId)?.unsub();
    screens.delete(taskId);
    await ptyManager.kill(taskId);
    ptyPids.delete(taskId);
    tasks.delete(taskId);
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
}

void main().catch((e: unknown) => { console.error(e); process.exit(1); });
