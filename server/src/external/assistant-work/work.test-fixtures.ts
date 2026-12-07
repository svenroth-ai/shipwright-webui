/*
 * work.test-fixtures.ts — a throwaway home, leads folder, data folder and
 * project for the assistant work route. The task list, the ledger, the project
 * checks and the state file are real; no process is started (the pty manager is
 * a recorder) and no triage tool runs.
 */
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { vi } from "vitest";

import { SdkSessionsStore } from "../../core/sdk-sessions-store.js";
import { workDigest } from "./body.js";
import { createLedger } from "./ledger.js";
import { campaignPrompt, fixPreamble, ITERATE_COMMAND } from "./prompt-check.js";
import { WORK_ROUTE, type WorkRouteDeps } from "./route.js";
import { wireAssistantWork } from "./wiring.js";

export const TOKEN = "T".repeat(43);
export const CLAUDE = process.platform === "win32" ? "C:\\tools\\claude.exe" : "/usr/bin/claude";
export const TRIAGE_ID = "trg-0a1b2c3d";

export function fixture() {
  const root = realpathSync.native(mkdtempSync(path.join(tmpdir(), "assistant-work-")));
  const dir = (...parts: string[]) => {
    const p = path.join(root, ...parts);
    mkdirSync(p, { recursive: true });
    return p;
  };
  const fx = { root, home: dir("home"), leads: dir("leads"), data: dir("data"), project: dir("project"), other: dir("other"), third: dir("third"), cleanup: () => rmSync(root, { recursive: true, force: true }) };
  return fx;
}
export type Fixture = ReturnType<typeof fixture>;

export interface Scenario {
  assistant?: string;
  stage?: "watches" | "proposes" | "acts";
  status?: string;
  writeRoots?: string[];
  kind?: "iterate" | "campaign" | "fix";
  project?: string;
  prompt?: string;
  campaign?: string;
  triageId?: string;
  requestId?: string;
  requestState?: string;
  operatorOnly?: string;
  item?: { id?: string; state?: string; decidedBy?: string; answerSha256?: string; ref?: string } | null;
  startProjects?: string[];
  extraAssistants?: Record<string, unknown>;
}

const defaultPrompt = (s: Scenario): string =>
  s.kind === "campaign" ? campaignPrompt(s.campaign ?? "2026-01-demo")
  : s.kind === "fix" ? `${fixPreamble(ITERATE_COMMAND, s.triageId ?? TRIAGE_ID)}"Build is red - the lint step fails"`
  : `${ITERATE_COMMAND} Add a health check to the service`;

export function assistantRecord(over: Record<string, unknown> = {}) {
  return {
    rev: 1, name: "Planner", skill: "planner", reports_to: null, stage: "acts", wake: { schedule: "0 8 * * *" },
    output: { name: "plan" }, budget: { window: "rolling-7d" }, learnings_path: "learnings.md",
    max_concurrent_tasks: 1, model: "balanced", status: "active", ...over,
  };
}

/** Writes leadwright.json for one request and returns the body the daemon would send. */
export function arrange(fx: Fixture, s: Scenario = {}) {
  const assistant = s.assistant ?? "planner";
  const kind = s.kind ?? "iterate";
  const project = s.project ?? fx.project;
  const prompt = s.prompt ?? defaultPrompt(s);
  const requestId = s.requestId ?? "req-1";
  const campaign = kind === "campaign" ? (s.campaign ?? "2026-01-demo") : undefined;
  const triageId = kind === "fix" ? (s.triageId ?? TRIAGE_ID) : undefined;
  const sha256 = workDigest(kind, project, prompt);
  const itemId = s.item ? (s.item.id ?? "item-1") : null;
  const title = "Add a health check";
  const at = "2026-12-07T08:00:00Z";
  const request = {
    kind: "task_create", assistant, sessionTaskId: "wake-1", at, state: s.requestState ?? (itemId ? "proposed" : "pending"), title, text: prompt,
    ...(itemId ? { item: itemId } : {}),
    work: { kind, project, sha256, ...(campaign ? { campaign } : {}), ...(triageId ? { triageId } : {}), ...(s.operatorOnly ? { operatorOnly: s.operatorOnly } : {}) },
  };
  const reason = `Start a work session in ${project}\n${prompt}`;
  const itemState = s.item?.state ?? "approved";
  const items = itemId
    ? {
        [itemId]: {
          rev: 1, kind: "task_proposal", assistant, at, ref: s.item?.ref ?? requestId, reason, state: itemState,
          answerLength: prompt.length, answerSha256: s.item?.answerSha256 ?? sha256,
          ...(itemState === "open" ? {} : { decidedBy: s.item?.decidedBy ?? "you" }),
        },
      }
    : {};
  writeFileSync(
    path.join(fx.leads, "leadwright.json"),
    JSON.stringify({
      schemaVersion: 1,
      assistants: { [assistant]: assistantRecord({ stage: s.stage ?? (itemId ? "proposes" : "acts"), status: s.status ?? "active", writeRoots: s.writeRoots ?? [] }), ...s.extraAssistants },
      items,
      startProjects: { [assistant]: s.startProjects ?? [project] },
      runtime: { requests: { [requestId]: request } },
    }),
  );
  return {
    assistant, requestId, itemId,
    idempotencyKey: itemId ? `task-proposal:${assistant}:${itemId}` : `request:${assistant}:${requestId}`,
    kind, project, prompt, sha256, title,
    ...(campaign ? { campaign } : {}),
    ...(triageId ? { triageId } : {}),
  };
}

export async function harness(fx: Fixture, over: Partial<WorkRouteDeps> = {}) {
  const store = new SdkSessionsStore(path.join(fx.data, "sdk-sessions.json"), {
    readFile: (p) => readFile(p, "utf8"),
    writeFile: (p, data) => writeFile(p, data, "utf8"),
    existsSync,
    mkdirSync: (p, o) => void mkdirSync(p, o),
    ensureFile: (p) => {
      try {
        writeFileSync(p, "{\"schemaVersion\":4,\"sessions\":[]}", { flag: "wx" });
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
      }
    },
  });
  await store.load();
  const ptys = new Map<string, { shell: string }>();
  const spawn = vi.fn((taskId: string, opts: { claude?: { program: string; args: string[] } }) => {
    const meta = { shell: opts.claude?.program ?? "pwsh" };
    ptys.set(taskId, meta);
    return meta as never;
  });
  const kill = vi.fn((taskId: string) => void ptys.delete(taskId));
  const ptyManager = { get: (id: string) => ptys.get(id) as never, spawn: spawn as never, kill: kill as never };
  const promote = vi.fn(async () => ({ kind: "ok" as const, operation: "promote", item: {} }));
  const campaignRelease = vi.fn(async () => undefined);
  const projects = () => [fx.project, fx.other, fx.third].map((p, i) => ({ id: `p${i}`, path: p }));
  const overrides: Partial<WorkRouteDeps> = {
    homeDir: fx.home,
    protectedDirs: [path.join(fx.home, ".claude"), fx.data],
    folderTrust: () => ({ trusted: true, by: fx.root }),
    verifyToken: (t) => (t === TOKEN ? { ok: true } : { ok: false, reason: "mismatch" as never, message: "wrong" }),
    claudeExecutable: () => ({ ok: true, file: CLAUDE }),
    promote: promote as never,
    campaignLock: async () => campaignRelease,
    ledger: createLedger(fx.data),
    env: { PATH: "x", LEADWRIGHT_ASSISTANT: "planner", Leadwright_Leads_Root: "y", SHIPWRIGHT_LEADS_ROUTE_SECRET: "s", CODEXTENDER_AUTH_TOKEN: "c", GH_TOKEN: "g" },
    ...over,
  };
  const work = wireAssistantWork({ store, ptyManager, dataDir: fx.data, leadsRoot: fx.leads, projects, overrides });
  const post = async (body: unknown, headers: Record<string, string> = { "x-leadwright-daemon-token": TOKEN }) => {
    const res = await work.router.request(WORK_ROUTE, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) });
    return { status: res.status, json: (await res.json()) as { error?: string; started?: boolean; taskId?: string; reused?: boolean } };
  };
  return { store, ptys, spawn, kill, promote, campaignRelease, work, post, ptyManager, projects, overrides };
}

export function writeCard(project: string, card: Record<string, unknown> = {}) {
  mkdirSync(path.join(project, ".shipwright"), { recursive: true });
  writeFileSync(
    path.join(project, ".shipwright", "triage.jsonl"),
    `${JSON.stringify({ event: "append", id: TRIAGE_ID, ts: "2026-12-01T00:00:00Z", source: "compliance", severity: "low", kind: "bug", title: "Build is red", detail: "the lint step fails", status: "triage", ...card })}\n`,
  );
}

export function writeCampaign(project: string, status: string, slug = "2026-01-demo") {
  const folder = path.join(project, ".shipwright", "planning", "iterate", "campaigns", slug);
  mkdirSync(folder, { recursive: true });
  writeFileSync(path.join(folder, "campaign.md"), `---\nslug: ${slug}\nstatus: ${status}\n---\n# Demo\n`);
  return path.join(folder, "campaign.md");
}
