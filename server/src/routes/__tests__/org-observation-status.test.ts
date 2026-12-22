import { appendFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { makeAssistant, writeAssistants } from "../../test/leadwright-state-fixture.js";
import { createOrgApiRouter } from "../org.js";

const lastAttemptAt = "2026-12-15T10:10:00.000Z";
const lastSuccessAt = "2026-12-15T10:00:00.000Z";
const claude = { lastAttemptAt, lastSuccessAt: lastAttemptAt, pending: 4, excluded: 1, problem: null };
const codex = { lastAttemptAt, lastSuccessAt, pending: null, excluded: null, problem: "read_failed" };
const unknown = { claude: null, codex: null };
let root: string;
let status: string;

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), "org-observation-status-"));
  const dir = path.join(root, "planner", "observations");
  mkdirSync(dir, { recursive: true });
  status = path.join(dir, "status.json");
  writeAssistants(root, { planner: makeAssistant("planner"), other: makeAssistant("other") });
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

function request(id = "planner") {
  return createOrgApiRouter({ leadsRoot: root, honoHost: "127.0.0.1" })
    .request("/api/org/leads/" + id + "/observation-status");
}

describe("observations status display metadata", () => {
  it("projects the two sources independently without returning private or arbitrary data", async () => {
    writeFileSync(status, JSON.stringify({ version: 1, sources: {
      claude: { ...claude, text: "private excerpt" },
      codex: { ...codex, path: "/private/rollout.jsonl", pending: 7, excluded: 4 },
    } }));
    const result = await request();
    expect(result.status).toBe(200);
    expect(result.headers.get("cache-control")).toBe("no-store");
    expect(await result.json()).toEqual({ claude, codex });
  });

  it("shows only the latest scoped wake and distinguishes persisted review from a scan", async () => {
    const audit = path.join(root, "planner", "audit.jsonl");
    const row = (kind: string, data: object, lead_id = "planner") =>
      JSON.stringify({ kind, data, lead_id, ts: lastAttemptAt }) + "\n";
    writeFileSync(status, JSON.stringify({ version: 1, sources: { claude: { ...claude, lastReviewAt: lastSuccessAt }, codex } }));
    writeFileSync(audit, " ".repeat(280_000) + "\n" +
      row("wake_start_refused", { stage: "start", reason: "folder_untrusted: private folder" }) +
      row("wake_session_started", { unconfirmed: false }, "other"));
    expect(await (await request()).json()).toEqual({
      claude: { ...claude, lastReviewAt: lastSuccessAt }, codex,
      wake: { at: lastAttemptAt, state: "refused", problem: "folder_untrusted" },
    });
    appendFileSync(audit, row("wake_session_started", { unconfirmed: false, privateContext: "never shown" }));
    expect(await (await request()).json()).toMatchObject({ wake: { at: lastAttemptAt, state: "started" } });
    appendFileSync(audit, row("wake_session_started", { unconfirmed: true }));
    expect(await (await request()).json()).toMatchObject({ wake: { at: lastAttemptAt, state: "unconfirmed" } });
  });

  it("projects only valid historical aggregate counts", async () => {
    const history = { queued: 1, working: 2, ready: 3, incomplete: 4, unavailable: 5 };
    writeFileSync(status, JSON.stringify({ version: 1, sources: { claude, codex }, historical: {
      claude: { ...history, privateText: "never shown" }, codex: { ...history, ready: 33 },
    } }));
    expect(await (await request()).json()).toEqual({ claude, codex, historical: { claude: history, codex: null } });
  });

  it("shows exact scoped session states and removes them immediately after an assistant edit", async () => {
    const sessionId = "12345678-1234-4123-8123-123456789abc";
    const other = "abcdabcd-abcd-4abc-8abc-abcdefabcdef";
    const observationSources = {
      claude: { mode: "sessions", sessions: [{ sessionId, project: root,
        history: { alias: "Architecture handover", identity: "fixture", prefix: { bytes: 0, digest: "0".repeat(64) },
          window: { mode: "all", from: null, confirmedAt: lastSuccessAt, throughByte: 0 } } }] },
      codex: { mode: "none" },
    };
    writeAssistants(root, { planner: makeAssistant("planner", { observationSources }) });
    writeFileSync(status, JSON.stringify({ version: 1, sources: { claude, codex }, historicalSessions: { revision: 1, sessions: [
      { client: "claude", id: sessionId, status: "unavailable", lastAttemptAt, privateText: "hidden" },
      { client: "claude", id: other, status: "working", lastAttemptAt },
      { client: "claude", id: sessionId, status: "made_up", lastAttemptAt },
    ] } }));
    expect(await (await request()).json()).toEqual({ claude, codex,
      sessions: [{ client: "claude", label: "Architecture handover · 56789abc", state: "unavailable", lastAttemptAt }],
    });
    writeAssistants(root, { planner: makeAssistant("planner", { rev: 2, observationSources }) });
    expect(await (await request()).json()).toEqual({ claude, codex });
  });

  it("projects scan counts and re-review progress without private data", async () => { // @covers FR-01.71
    const threadId = "12345678-1234-4123-8123-123456789abc";
    const replay = { id: "0e8334d9-43fa-4bb9-8ca3-541dd749de76", identity: "fixture-only",
      prefix: { bytes: 12, digest: "0".repeat(64) }, window: { mode: "all", from: null, confirmedAt: lastSuccessAt, throughByte: 12 } };
    const observationSources = { claude: { mode: "none" }, codex: { mode: "sessions", sessions: [{ threadId, project: root, replay,
      rollout: "sessions/2026/12/15/rollout-2026-12-15T10-00-00-" + threadId + ".jsonl" }] } };
    writeAssistants(root, { planner: makeAssistant("planner", { observationSources }) });
    const coverage = { direct: 9, unverified: 1, automatic: 2, outsideScope: 3, excluded: 0 };
    const doc = { version: 1, sources: { claude, codex },
      codexSessions: { revision: 1, sessions: [{ id: threadId, lastAttemptAt, problem: null, coverage: { ...coverage, cwd: "private" } }] },
    };
    writeFileSync(status, JSON.stringify(doc));
    const view = { client: "codex", label: "Session · 56789abc", lastAttemptAt, coverage };
    expect(await (await request()).json()).toEqual({ claude, codex, sessions: [{ ...view, state: "ready", scanOnly: true }] });
    writeFileSync(status, JSON.stringify({ ...doc, historicalSessions: { revision: 1, sessions: [
      { client: "codex", id: threadId, lastAttemptAt, status: "working", replay: true, replayActive: true, reviewed: 4, coverage, draft: "private" },
    ] } }));
    expect(await (await request()).json()).toEqual({ claude, codex, sessions: [{ ...view, state: "working", replay: true, active: true, reviewed: 4 }] });
    writeAssistants(root, { planner: makeAssistant("planner", { rev: 2 }) });
    expect(await (await request()).json()).toEqual({ claude, codex });
  });

  it("keeps the healthy source when the other uses an unknown problem or has invalid fields", async () => {
    writeFileSync(status, JSON.stringify({ version: 1, sources: { claude, codex: { ...codex, problem: "raw error" } } }));
    expect(await (await request()).json()).toEqual({ claude, codex: null });
    writeFileSync(status, JSON.stringify({ version: 1, sources: { claude: { ...claude, lastAttemptAt: "yesterday" }, codex } }));
    expect(await (await request()).json()).toEqual({ claude: null, codex });
  });

  it("reports both sources unknown when missing, malformed, oversized or on an unsupported version", async () => {
    expect(await (await request()).json()).toEqual(unknown);
    for (const body of ["{ invalid", " ".repeat(40_000), JSON.stringify({ version: 2, sources: { claude, codex } })]) {
      writeFileSync(status, body);
      expect(await (await request()).json()).toEqual(unknown);
    }
    expect((await request("missing")).status).toBe(403);
  });

  it("refuses an observations directory linked to a different assistant, even inside the leads root", async () => {
    const other = path.join(root, "other", "observations");
    mkdirSync(other, { recursive: true });
    writeFileSync(path.join(other, "status.json"), JSON.stringify({ version: 1, sources: { claude, codex } }));
    rmSync(path.dirname(status), { recursive: true });
    symlinkSync(other, path.dirname(status), process.platform === "win32" ? "junction" : "dir");
    expect(await (await request()).json()).toEqual(unknown);
  });
});
