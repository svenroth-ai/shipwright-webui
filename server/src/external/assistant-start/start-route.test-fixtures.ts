/*
 * start-route.test-fixtures.ts — the start route with every collaborator faked
 * except the auth chain (the real org write guard and operator-route guard)
 * and the launch spec check (real, on a throwaway leads folder). No process
 * is started: the pty manager is a recorder. Shared by start-route.test.ts and
 * start-once.test.ts (WU 4A2).
 */
import path from "node:path";
import { vi } from "vitest";

import type { LeadwrightCliOutcome } from "../../core/leadwright-cli-client.js";
import type { DaemonTokenCheck } from "../../core/leadwright-daemon-token.js";
import type { LeadwrightStateResult } from "../../core/leadwright-state-reader.js";
import type { PtySpawnOpts } from "../../terminal/pty-manager.js";
import type { ExternalTask } from "../../core/sdk-sessions-store.js";
import { createOperatorRouteGuard } from "../../lib/operator-route-guard.js";
import { resolveTrustedOrigins } from "../../lib/resolveTrustedOrigins.js";
import { orgWriteGuard } from "../../routes/org-write-guard.js";
import { ASSISTANT, SESSION_UUID, TASK_ID, specReply, type LeadsFixture } from "./assistant-start.test-fixtures.js";
import { createStartAuth } from "./start-auth.js";
import { createStartRouter } from "./start-route.js";

export const TOKEN = "T".repeat(43);
export const URL = `/api/external/tasks/${TASK_ID}/start-in-terminal`;
export const BROWSER = { "content-type": "application/json", "sec-fetch-site": "same-origin", origin: "http://localhost:5173", "user-agent": "test" };

export function harness(fx: LeadsFixture, over: { task?: Partial<ExternalTask>; state?: LeadwrightStateResult; readState?: () => LeadwrightStateResult; reply?: LeadwrightCliOutcome; contract?: LeadwrightCliOutcome; trusted?: boolean; transcript?: boolean; claimAfter?: string; ptyLive?: boolean | string; ptyAppearsDuringSave?: boolean | string; policyEnv?: Record<string, string>; viteDev?: boolean; beforeLock?: (row: ExternalTask) => void; spawnThrows?: Error; preflight?: () => Promise<void>; modelProof?: { waitMs: number; terminalText?: string; echo?: (data: string) => string; spawn: (opts: PtySpawnOpts) => void; writeError?: string; replaceOnWrite?: boolean } } = {}) {
  let row: ExternalTask = { taskId: TASK_ID, sessionUuid: SESSION_UUID, title: "Weekly plan", state: "draft", claimedBy: ASSISTANT, ...over.task } as ExternalTask;
  let refreshes = 0;
  let ptyLive = over.ptyLive;
  const store = {
    get: (id: string) => (id === TASK_ID ? row : undefined),
    refreshRowFromDisk: vi.fn(async () => {
      refreshes++;
      if (refreshes > 1 && over.claimAfter !== undefined) row = { ...row, claimedBy: over.claimAfter };
      return row;
    }),
    patch: vi.fn((_id: string, p: Partial<ExternalTask>) => (row = { ...row, ...p })),
    // The real store runs `underLock` on the merged rows inside the lock; here the one row is the map.
    persist: vi.fn(async (underLock?: (m: Map<string, ExternalTask>) => void) => {
      over.beforeLock?.(row);
      underLock?.(new Map([[TASK_ID, row]]));
      if (over.ptyAppearsDuringSave) ptyLive = over.ptyAppearsDuringSave; // a terminal came up while the record was written
    }),
  };
  let proofTerminal = { shell: fx.claudeExe };
  let proofRunning = false;
  const spawn = vi.fn((_task?: string, options?: PtySpawnOpts) => {
    if (over.modelProof !== undefined && options !== undefined) {
      proofRunning = true;
      over.modelProof.spawn(options);
      return proofTerminal as never;
    }
    if (over.spawnThrows) throw over.spawnThrows;
    return { shell: fx.claudeExe } as never; // the pty's meta (the start route keys its run by it)
  });
  let echo: string | undefined;
  const write = vi.fn((_taskId: string, _data: string, _from: string, done?: (error?: Error) => void) => {
    echo = over.modelProof?.echo?.(_data);
    if (over.modelProof?.replaceOnWrite) proofTerminal = { shell: fx.claudeExe };
    done?.(over.modelProof?.writeError === undefined ? undefined : new Error(over.modelProof.writeError));
  });
  const kill = vi.fn(async () => { proofRunning = false; });
  const ptyManager = { ...(over.preflight ? { preflight: over.preflight } : {}), write, kill, peekTerminalText: () => echo ?? over.modelProof?.terminalText ?? "❯ ", get: () => proofRunning ? proofTerminal : (ptyLive ? ({ shell: typeof ptyLive === "string" ? ptyLive : fx.claudeExe } as never) : undefined), spawn };
  const cfg = path.join(fx.leadsRoot, "daemon-config.json");
  const configDeps = { existsSync: (p: string) => path.resolve(p) === path.resolve(cfg), readFileSync: () => JSON.stringify({ leadsRoot: fx.leadsRoot, sdkSessionsPath: fx.sdkSessionsPath }) };
  const runCli = vi.fn(async () => over.reply ?? ({ kind: "ok", reply: specReply(fx) } as LeadwrightCliOutcome));
  const checkContract = vi.fn(async () => over.contract ?? ({ kind: "ok", reply: { contractVersion: 2, ok: true } }) as LeadwrightCliOutcome);
  const verifyToken = vi.fn((presented: string): DaemonTokenCheck => (presented === TOKEN ? { ok: true } : { ok: false, reason: "token_mismatch", message: "no" }));
  const policy = resolveTrustedOrigins(over.policyEnv ?? {}, vi.fn(() => "100.64.0.1\n"), { viteDev: over.viteDev === true });
  const auth = createStartAuth({ verifyToken, browserGuards: [orgWriteGuard, createOperatorRouteGuard({ policy, audit: () => {} })] });
  const app = createStartRouter({
    store,
    ptyManager: ptyManager as never,
    auth,
    leadsRoot: fx.leadsRoot,
    leadwrightCheckoutRoot: fx.lwRoot,
    webuiCheckout: fx.webuiRoot,
    sdkSessionsPath: fx.sdkSessionsPath,
    readState: over.readState ?? (() => over.state ?? { ok: true, state: { schemaVersion: 1, assistants: { [ASSISTANT]: {} as never } } }),
    claudeExecutable: () => ({ ok: true, file: fx.claudeExe }),
    jsonlExistsOnDisk: async () => over.transcript ?? false,
    runCli: runCli as never,
    cliOptions: { configDeps },
    checkContract: checkContract as never,
    folderTrust: () => (over.trusted === false ? { trusted: false, reason: "untrusted" } : { trusted: true, by: fx.leadsRoot }),
    now: () => new Date("2026-12-01T10:00:00Z"),
    modelProofWaitMs: over.modelProof?.waitMs,
  });
  const post = (headers: Record<string, string>, body?: string) => app.request(URL, { method: "POST", headers, body });
  return { post, spawn, write, kill, store, runCli, verifyToken, row: () => row };
}
