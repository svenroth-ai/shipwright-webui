/*
 * intent-report-reader.ts — read-only observer of
 * `<projectPath>/.shipwright/compliance/intent-report.json` (intent pyramid U9a).
 *
 * The shipwright compliance plugin publishes that file beside dashboard.md when
 * the project declares an intent (`.shipwright/planning/intent.md`): the
 * dashboard's page one as data (grade line, capabilities, key scenarios). Shape:
 * shipwright `shared/schemas/intent_report.schema.json`, reader contract
 * `shared/contracts/compliance.py` (`read_intent_report`). WebUI never writes it.
 *
 * Four honest states, never a throw:
 *   - `not_applicable` : file absent, or the report says `applicable: false`
 *                        (a project without intent.md) — the UI shows no entry.
 *   - `newer`          : `report_version` is a number this reader does not know;
 *                        the UI says "report from a newer Shipwright".
 *   - `invalid`        : unreadable, not JSON, or not the published shape.
 *   - `ok`             : a validated report.
 *
 * The contract is additive: unknown keys are ignored (and dropped here), so a
 * new producer key never breaks this reader. `validateIntentReport` is a
 * hand-written structural check of exactly the fields the view reads (no JSON
 * Schema validator is a webui dependency); it is pure and exported for tests.
 */

import { readFile as fsReadFile } from "node:fs/promises";
import { join } from "node:path";

import type { IntentReport } from "./intent-report-types.js";

export type { IntentReport } from "./intent-report-types.js";

/** The report_version this reader understands (shipwright INTENT_REPORT_VERSION). */
export const INTENT_REPORT_VERSION = 1;

export type IntentReportReadResult =
  | { status: "ok"; report: IntentReport }
  | { status: "not_applicable" }
  | { status: "newer"; reportVersion: number }
  | { status: "invalid"; reason: string };

export interface ReadIntentReportDeps {
  /** Injected for tests; defaults to fs/promises.readFile + utf-8. */
  readFile?: (path: string) => Promise<string>;
}

const REPORT_REL_PATH = [".shipwright", "compliance", "intent-report.json"] as const;
const RETRYABLE_FS_CODES = new Set(["EBUSY", "EPERM", "EACCES"]);

type Json = Record<string, unknown>;

const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === "string";
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isCount = (v: unknown): v is number => isNum(v) && Number.isInteger(v) && v >= 0;
const isStrArr = (v: unknown): v is string[] => Array.isArray(v) && v.every(isStr);
const optStr = (v: unknown): string | null => (isStr(v) ? v : null);

/**
 * Check one report object and return the trimmed, typed copy — or the first
 * problem as a plain clause. Pure. Expects `report_version` already checked.
 */
export function validateIntentReport(doc: Json): { ok: true; report: IntentReport } | { ok: false; reason: string } {
  const bad = (what: string) => ({ ok: false as const, reason: `intent report: ${what}` });

  if (!isStr(doc.generated)) return bad("generated is not a string");
  if (typeof doc.applicable !== "boolean") return bad("applicable is not a boolean");

  const g = doc.grade;
  if (!isObj(g)) return bad("grade is not an object");
  if (!isStr(g.letter) || !isStr(g.verdict) || !isStr(g.line) || !isStr(g.band)) {
    return bad("grade is missing letter, band, verdict or line");
  }
  if (typeof g.gradeable !== "boolean" || typeof g.contradicts !== "boolean") {
    return bad("grade.gradeable or grade.contradicts is not a boolean");
  }
  if (!(g.score === null || isNum(g.score))) return bad("grade.score is not a number or null");
  if (!isStrArr(g.issues)) return bad("grade.issues is not a list of strings");

  const caps: IntentReport["capabilities"] = [];
  if (!Array.isArray(doc.capabilities)) return bad("capabilities is not a list");
  for (const c of doc.capabilities) {
    if (!isObj(c) || !isStr(c.id) || !isStr(c.name)) return bad("a capability lacks id or name");
    if (![c.frs_total, c.frs_tested, c.scenarios_total, c.scenarios_proven, c.open_gaps].every(isCount)) {
      return bad(`capability ${c.id} has a count that is not a whole number`);
    }
    caps.push({
      id: c.id,
      name: c.name,
      declaredStatus: optStr(c.declared_status) ?? "assumption",
      frsTotal: c.frs_total as number,
      frsTested: c.frs_tested as number,
      scenariosTotal: c.scenarios_total as number,
      scenariosProven: c.scenarios_proven as number,
      openGaps: c.open_gaps as number,
    });
  }

  const scns: IntentReport["scenarios"] = [];
  if (!Array.isArray(doc.scenarios)) return bad("scenarios is not a list");
  for (const s of doc.scenarios) {
    if (!isObj(s) || !isStr(s.id) || !isStr(s.text)) return bad("a scenario lacks id or text");
    if (!isStrArr(s.frs) || !isStrArr(s.capabilities) || !isStrArr(s.blocking) || typeof s.proven !== "boolean") {
      return bad(`scenario ${s.id} has a malformed frs, capabilities, blocking or proven`);
    }
    scns.push({
      id: s.id,
      text: s.text,
      declaredStatus: optStr(s.declared_status) ?? "assumption",
      frs: s.frs,
      capabilities: s.capabilities,
      proven: s.proven,
      blocking: s.blocking,
    });
  }

  const u = doc.unassigned;
  if (!isObj(u) || !isCount(u.frs_total) || !isCount(u.frs_tested) || !isStrArr(u.frs)) {
    return bad("unassigned is malformed");
  }
  const sm = doc.summary;
  if (
    !isObj(sm) ||
    ![sm.capabilities, sm.capabilities_clear, sm.scenarios, sm.scenarios_proven, sm.frs, sm.frs_tested].every(isCount)
  ) {
    return bad("summary is malformed");
  }

  return {
    ok: true,
    report: {
      reportVersion: INTENT_REPORT_VERSION,
      generated: doc.generated,
      product: optStr(doc.product),
      grade: {
        letter: g.letter,
        score: g.score === null ? null : (g.score as number),
        gradeable: g.gradeable,
        band: g.band,
        verdict: g.verdict,
        contradicts: g.contradicts,
        issues: g.issues,
        line: g.line,
      },
      capabilities: caps,
      scenarios: scns,
      unassigned: { frsTotal: u.frs_total, frsTested: u.frs_tested, frs: u.frs },
      summary: {
        capabilities: sm.capabilities as number,
        capabilitiesClear: sm.capabilities_clear as number,
        scenarios: sm.scenarios as number,
        scenariosProven: sm.scenarios_proven as number,
        scenariosWithoutPath: isCount(sm.scenarios_without_path) ? sm.scenarios_without_path : null,
        frs: sm.frs as number,
        frsTested: sm.frs_tested as number,
      },
    },
  };
}

/** Pure parse of the file text (exported for tests). */
export function parseIntentReport(raw: string): IntentReportReadResult {
  let doc: unknown;
  try {
    doc = JSON.parse(raw);
  } catch {
    return { status: "invalid", reason: "intent report is not valid JSON" };
  }
  if (!isObj(doc)) return { status: "invalid", reason: "intent report is not a JSON object" };

  const version = doc.report_version;
  if (!isNum(version) || !Number.isInteger(version)) {
    return { status: "invalid", reason: "intent report has no whole-number report_version" };
  }
  // A project without intent.md: nothing to show (whatever the version), and the
  // rest of the file is empty by contract, so it is not validated further.
  if (doc.applicable === false) return { status: "not_applicable" };
  if (version > INTENT_REPORT_VERSION) return { status: "newer", reportVersion: version };
  if (version !== INTENT_REPORT_VERSION) {
    return { status: "invalid", reason: `intent report: unknown report_version ${version}` };
  }

  const checked = validateIntentReport(doc);
  return checked.ok ? { status: "ok", report: checked.report } : { status: "invalid", reason: checked.reason };
}

const isRetryable = (err: unknown): boolean => {
  const code = (err as NodeJS.ErrnoException | undefined)?.code;
  return Boolean(code && RETRYABLE_FS_CODES.has(code));
};
const isNotFound = (err: unknown): boolean => (err as NodeJS.ErrnoException | undefined)?.code === "ENOENT";
// The error code only: Node's message carries the absolute file path.
const stringifyErr = (err: unknown): string => (err as NodeJS.ErrnoException | undefined)?.code ?? "unreadable";

/**
 * Read + parse the project's intent report. A missing file is
 * `not_applicable` (never an error): a project without intent.md has none.
 * One retry on the transient Windows fs codes the report write can briefly raise.
 */
export async function readIntentReport(
  projectPath: string,
  deps: ReadIntentReportDeps = {},
): Promise<IntentReportReadResult> {
  const path = join(projectPath, ...REPORT_REL_PATH);
  const read = deps.readFile ?? ((p: string) => fsReadFile(p, "utf-8"));

  let raw: string;
  try {
    raw = await read(path);
  } catch (err) {
    if (isNotFound(err)) return { status: "not_applicable" };
    if (!isRetryable(err)) return { status: "invalid", reason: `read failed: ${stringifyErr(err)}` };
    try {
      raw = await read(path);
    } catch (err2) {
      if (isNotFound(err2)) return { status: "not_applicable" };
      return { status: "invalid", reason: `read failed: ${stringifyErr(err2)}` };
    }
  }
  return parseIntentReport(raw);
}
