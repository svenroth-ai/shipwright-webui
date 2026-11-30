/*
 * spike-cli-cold-start.ts — campaign assistant-sessions, unit S, question 6.
 *
 * SPIKE PROBE, NOT SHIPPED: nothing imports this file and no npm script or CI
 * job runs it. It measures, on the machine it runs on:
 *   (a) the cold start of a Leadwright CLI call made the way the WebUI makes
 *       one today: `runLeadwrightPreflight` (server/src/core/
 *       leadwright-preflight-transport.ts) -> resolveSpawn -> tsx.cmd ->
 *       scripts/check-setup.ts --stdin --json (the only Leadwright script the
 *       WebUI calls; the brief's `leadwright` CLI does not exist yet);
 *   (b) the same script through `node <tsx cli.mjs>` without the cmd shim;
 *   (c) a bare `node -e 0` baseline;
 *   (d) whether a console window becomes visible when a console-less parent
 *       (the production server is started `detached: true` by
 *       scripts/deploy-swap.mjs) makes that call, with and without windowsHide.
 *
 * Usage (from the server/ directory so tsx resolves):
 *   node node_modules/tsx/dist/cli.mjs ../scripts/spike-cli-cold-start.ts timing <leadwrightCheckout> [runs]
 *   node node_modules/tsx/dist/cli.mjs ../scripts/spike-cli-cold-start.ts window <leadwrightCheckout> <outDir>
 */
import { spawn, spawnSync, execFileSync } from "node:child_process";
import { writeFileSync, readFileSync, existsSync, renameSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { runLeadwrightPreflight } from "../server/src/core/leadwright-preflight-transport.js";

const PROPOSAL = {
  orgChart: { version: 2 as const, po: "po", leads: {} },
  charters: [],
  daemonConfig: { orgChartPath: "/leads/org-chart.json", webuiBaseUrl: "http://localhost:5173" },
};

const here = path.dirname(fileURLToPath(import.meta.url));

function ms(start: bigint): number {
  return Number((process.hrtime.bigint() - start) / 1_000_000n);
}

function stats(xs: number[]): string {
  const s = [...xs].sort((a, b) => a - b);
  const median = s[Math.floor(s.length / 2)];
  return `runs=${JSON.stringify(xs)} min=${s[0]} median=${median} max=${s[s.length - 1]}`;
}

async function timing(checkout: string, runs: number): Promise<void> {
  const viaTransport: number[] = [];
  for (let i = 0; i < runs; i++) {
    const t = process.hrtime.bigint();
    const r = await runLeadwrightPreflight(checkout, PROPOSAL);
    viaTransport.push(ms(t));
    if (i === 0) console.log(`transport result[0]: ranOk=${r.ranOk} ${r.ranOk ? `ok=${r.result.ok} findings=${r.result.findings.length}` : r.reason}`);
  }
  console.log(`(a) WebUI transport (tsx.cmd via cmd.exe): ${stats(viaTransport)}`);

  const tsxCli = path.join(checkout, "node_modules", "tsx", "dist", "cli.mjs");
  const direct: number[] = [];
  for (let i = 0; i < runs; i++) {
    const t = process.hrtime.bigint();
    const r = spawnSync(process.execPath, [tsxCli, path.join(checkout, "scripts", "check-setup.ts"), "--stdin", "--json"], {
      cwd: checkout, input: JSON.stringify(PROPOSAL), encoding: "utf-8", windowsHide: true,
    });
    direct.push(ms(t));
    if (i === 0) console.log(`direct result[0]: exit=${r.status} stdoutBytes=${r.stdout.length}`);
  }
  console.log(`(b) node + tsx cli.mjs, no cmd shim:       ${stats(direct)}`);

  const bare: number[] = [];
  for (let i = 0; i < runs; i++) {
    const t = process.hrtime.bigint();
    spawnSync(process.execPath, ["-e", "0"], { windowsHide: true });
    bare.push(ms(t));
  }
  console.log(`(c) bare node -e 0 baseline:              ${stats(bare)}`);
}

/** Visible top-level windows: pid + title, via user32 EnumWindows. */
function visibleWindows(): Array<{ pid: number; title: string }> {
  const ps1 = path.join(here, "spike-visible-windows.ps1");
  const out = execFileSync("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", ps1], {
    encoding: "utf-8", windowsHide: true,
  });
  return JSON.parse(out.trim() || "[]") as Array<{ pid: number; title: string }>;
}

/** Runs INSIDE the detached (console-less) parent. */
async function windowChild(checkout: string, outFile: string, hide: boolean): Promise<void> {
  const before = visibleWindows();
  let childPid = -1;
  const wrapped = ((cmd: string, args: string[], opts: Record<string, unknown>) => {
    const c = spawn(cmd, args, hide ? { ...opts, windowsHide: true } : opts);
    childPid = c.pid ?? -1;
    return c;
  }) as unknown as typeof spawn;
  const t = process.hrtime.bigint();
  const pending = runLeadwrightPreflight(checkout, PROPOSAL, { spawn: wrapped });
  await new Promise((r) => setTimeout(r, 700));
  const during = visibleWindows();
  const result = await pending;
  const elapsed = ms(t);
  const known = new Set(before.map((w) => `${w.pid}|${w.title}`));
  const appeared = during.filter((w) => !known.has(`${w.pid}|${w.title}`));
  const consoleProbeExit = spawnSync("powershell.exe", ["-NoProfile", "-Command", "[Console]::WindowWidth"], { windowsHide: true }).status;
  // tmp + rename so the parent never reads a half-written result.
  writeFileSync(`${outFile}.tmp`, JSON.stringify({ hide, childPid, elapsed, ranOk: result.ranOk, appeared, beforeCount: before.length, duringCount: during.length, parentProbeExit: consoleProbeExit }, null, 2));
  renameSync(`${outFile}.tmp`, outFile);
}

async function windowParent(checkout: string, outDir: string): Promise<void> {
  for (const hide of [false, true]) {
    // A fresh name per run: a stale file from an earlier run can never be read as this run's result.
    const outFile = path.join(outDir, `window-${hide ? "hide" : "nohide"}-${process.pid}-${Date.now()}.json`);
    // Same shape as scripts/deploy-swap.mjs startServer(): detached, no stdio console.
    const child = spawn(process.execPath, [path.join(here, "..", "server", "node_modules", "tsx", "dist", "cli.mjs"), fileURLToPath(import.meta.url), "window-child", checkout, outFile, hide ? "1" : "0"], {
      cwd: path.join(here, "..", "server"), detached: true, stdio: "ignore", shell: false,
    });
    child.unref();
    const deadline = Date.now() + 60_000;
    while (!existsSync(outFile) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 250));
    if (!existsSync(outFile)) {
      // Do not leave the detached child (and its cmd/tsx tree) running without an owner.
      if (child.pid) spawnSync("taskkill", ["/T", "/F", "/PID", String(child.pid)], { windowsHide: true });
      console.error(`no result for hide=${hide} within 60 s`);
      process.exit(1);
    }
    console.log(readFileSync(outFile, "utf-8"));
  }
}

// No top-level await: scripts/ has no package.json, so tsx loads this .ts file as CommonJS.
async function main(): Promise<void> {
  const [mode, checkout, a, b] = process.argv.slice(2);
  if (mode === "timing") await timing(checkout, Number(a ?? 5));
  else if (mode === "window") await windowParent(checkout, a);
  else if (mode === "window-child") await windowChild(checkout, a, b === "1");
  else { console.error("usage: timing|window <leadwrightCheckout> ..."); process.exit(2); }
}
void main();
