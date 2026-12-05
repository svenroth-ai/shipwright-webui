/*
 * answer.contract.test.ts — the published answer contract
 * (server/src/contracts/answer.contract.json, WU 11) against the route's real
 * behaviour. Leadwright (LW 12) vendors the file, so a route that changes
 * without it breaks the watcher silently. This test fails when:
 *   - the path, the daemon header, the typing window, the land timeout or the
 *     length cap in code differ from the file;
 *   - the refusal reasons in code and in the file are not the same set;
 *   - a real success answer (text and menu) has a field the file does not
 *     list, lacks one, or carries a value of another type or outside its enum;
 *   - the route source writes an error code the file does not list, with
 *     another status, or the file lists one no source writes any more.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { DAEMON_TOKEN_HEADER } from "../core/leadwright-daemon-token.js";
import { ANSWER_CONTRACT_VERSION, ANSWER_REFUSAL_REASONS, ANSWER_ROUTE, LAND_TIMEOUT_MS, TYPING_WINDOW_MS } from "../external/assistant-answer/answer-route.js";
import { MAX_ANSWER_CHARS } from "../external/assistant-answer/answer-text.js";
import { MENU_SCREEN, TASK_ID, WATCHER, answerHarness, stateWith, askEntry, toolResult, userEntry, type AnswerHarness } from "../external/assistant-answer/answer-route.test-fixtures.js";

interface FieldSpec {
  type: string;
  const?: unknown;
  enum?: string[];
}
interface Contract {
  contractVersion: number;
  request: { fields: Record<string, { type: string; optional?: boolean; pattern?: string }> };
  route: { path: string; methods: string[] };
  auth: { daemon: { header: string } };
  typingWindowMs: number;
  landTimeoutMs: number;
  writes: { text: string };
  success: { status: number; fields: Record<string, FieldSpec> };
  refusal: { status: number };
  refusalReasons: Record<string, string>;
  errors: { error: string; status: number; source: string }[];
}

const contract = JSON.parse(readFileSync(path.join(import.meta.dirname, "answer.contract.json"), "utf8")) as Contract;
const ANSWER_DIR = path.join(import.meta.dirname, "..", "external", "assistant-answer");
const ROUTE_SRC = readFileSync(path.join(ANSWER_DIR, "answer-route.ts"), "utf8");
// The gate moved to its own file (a size split); its codes are the route's codes.
const GATE_SRC = readFileSync(path.join(ANSWER_DIR, "answer-gate.ts"), "utf8");

function problemsOf(body: Record<string, unknown>, fields: Record<string, FieldSpec>): string[] {
  const problems: string[] = [];
  for (const [name, spec] of Object.entries(fields)) {
    if (!(name in body)) {
      problems.push(`missing field '${name}'`);
      continue;
    }
    const value = body[name];
    const actual = value === null ? "null" : typeof value;
    if (!spec.type.split("|").includes(actual)) problems.push(`field '${name}' is ${actual}, the contract says ${spec.type}`);
    if ("const" in spec && value !== spec.const) problems.push(`field '${name}' is ${JSON.stringify(value)}`);
    if (spec.enum !== undefined && value !== null && !spec.enum.includes(value as string)) problems.push(`field '${name}' value '${String(value)}' is not in the contract's list`);
  }
  for (const name of Object.keys(body)) if (!(name in fields)) problems.push(`field '${name}' is not in the contract`);
  return problems;
}

let h: AnswerHarness | undefined;
afterEach(() => h?.cleanup());

describe("answer contract: constants", () => {
  // @covers FR-01.79
  it("the new contract version is pinned: 2, with the itemId request field and the result success field", () => {
    expect(contract.contractVersion).toBe(2);
    expect(ANSWER_CONTRACT_VERSION).toBe(contract.contractVersion);
    expect(Object.keys(contract.request.fields).sort()).toEqual(["answer", "assistant", "itemId", "turnRef"]);
    expect(contract.request.fields.itemId).toMatchObject({ type: "string", optional: true });
    expect(contract.success.fields.result).toMatchObject({ type: "string", enum: ["sent", "already_sent"] });
    expect(contract.refusalReasons).toHaveProperty("item_required");
    expect(contract.errors.find((e) => e.error === "send_indeterminate")).toMatchObject({ status: 409 });
  });

  // @covers FR-01.10
  it("path, header, typing window, land timeout and length cap match the code", () => {
    expect(contract.route.path).toBe(ANSWER_ROUTE);
    expect(contract.route.methods).toEqual(["POST"]);
    expect(contract.auth.daemon.header).toBe(DAEMON_TOKEN_HEADER);
    expect(contract.typingWindowMs).toBe(TYPING_WINDOW_MS);
    expect(contract.landTimeoutMs).toBe(LAND_TIMEOUT_MS);
    expect(contract.writes.text).toContain(`longer than ${MAX_ANSWER_CHARS} characters`);
  });

  // @covers FR-01.10
  it("the refusal reasons are the same set in code and file", () => {
    expect(Object.keys(contract.refusalReasons).sort()).toEqual([...ANSWER_REFUSAL_REASONS].sort());
  });
});

describe("answer contract: real answers", () => {
  // @covers FR-01.10
  it("a text answer's fields match the file", async () => {
    h = answerHarness();
    const res = await h.post({ assistant: WATCHER, turnRef: "a-1", answer: "go" });
    expect(res.status).toBe(contract.success.status);
    expect(problemsOf(await res.json(), contract.success.fields)).toEqual([]);
  });

  // @covers FR-01.79
  it("a replayed item's answer (already_sent) has the success fields of the file", async () => {
    const sha = (await import("node:crypto")).createHash("sha256").update("go", "utf8").digest("hex");
    h = answerHarness({ state: stateWith({ stage: "proposes", items: { "item-1": { rev: 1, kind: "watcher_answer", assistant: WATCHER, ref: "a-1", sessionTaskId: TASK_ID, at: "2026-12-02T09:00:00Z", state: "approved", decidedBy: "you", answerSha256: sha, answerLength: 2 } } }) });
    const request = { assistant: WATCHER, turnRef: "a-1", answer: "go", itemId: "item-1" };
    const first = await h.post(request);
    expect(problemsOf(await first.json(), contract.success.fields)).toEqual([]);
    const again = await h.post(request);
    expect(again.status).toBe(contract.success.status);
    const body = await again.json();
    expect(problemsOf(body, contract.success.fields)).toEqual([]);
    expect(body.result).toBe("already_sent");
  });

  // @covers FR-01.10
  it("a menu answer's fields match the file", async () => {
    h = answerHarness({ transcript: [userEntry("u-1"), askEntry("a-2", "toolu_1")], screen: MENU_SCREEN, onLandPoll: () => [toolResult("u-2", "toolu_1")] });
    const res = await h.post({ assistant: WATCHER, turnRef: "toolu_1", answer: "Green" });
    expect(res.status).toBe(contract.success.status);
    expect(problemsOf(await res.json(), contract.success.fields)).toEqual([]);
  });

  // @covers FR-01.10
  it("a refusal has the file's status and a listed reason", async () => {
    h = answerHarness();
    const res = await h.post({ assistant: WATCHER, turnRef: "elsewhere", answer: "go" });
    expect(res.status).toBe(contract.refusal.status);
    const body = await res.json();
    expect(body.error).toBe("answer_refused");
    expect(Object.keys(contract.refusalReasons)).toContain(body.reason);
  });
});

describe("answer contract: error codes in the source", () => {
  // @covers FR-01.10
  it("every error the route writes is listed with its status, and every listed one is written", () => {
    // The POST handler's errors, its gate included (the Mission activity GET is WebUI-internal; its codes are a subset).
    const post = GATE_SRC + ROUTE_SRC.slice(ROUTE_SRC.indexOf("export function registerAnswerRoutes"), ROUTE_SRC.indexOf("app.get(ANSWER_LINES_ROUTE"));
    const written = new Map<string, Set<number>>();
    for (const m of post.matchAll(/error: "([a-z_]+)"(?:[^)]*?\}, (\d{3})\)|[^}]*\}, status: (\d{3}) \})/g)) {
      const set = written.get(m[1]) ?? new Set<number>();
      set.add(Number(m[2] ?? m[3]));
      written.set(m[1], set);
    }
    const listed = new Map(contract.errors.map((e) => [e.error, e.status]));
    for (const [code, statuses] of written) {
      expect(listed.has(code), `${code} is written but not in the contract`).toBe(true);
      for (const s of statuses) expect(s, `${code} status`).toBe(listed.get(code));
    }
    for (const code of listed.keys()) expect(written.has(code), `${code} is in the contract but never written`).toBe(true);
  });
});
