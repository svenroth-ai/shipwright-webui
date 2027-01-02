import type { AssistantSchedules } from "./assistant-schedules.js";
import type { SetupSuggestion } from "./setup-suggestions.js";
/*
 * core/leadwright-state-reader.ts — the ONE server reader for
 * `<leadsRoot>/leadwright.json`, Leadwright's own state file
 * (assistant-sessions WU B1; brief sections 1a, 5a, 5b).
 *
 * Contract consumed: Leadwright `schemas/leadwright-state.schema.json`
 * (origin/main e3a5917, unit 0A2), vendored verbatim at
 * `../vendor/leadwright/leadwright-state.schema.json` and pinned by
 * `types/leadwright-schema-drift.test.ts`. Leadwright is the only writer
 * (lock + tmp/rename); this repo only reads the file here and writes it
 * only through the Leadwright CLI (WU B2).
 *
 * Behaviour:
 *   - missing file            -> `absent` (Leadwright is not set up; the
 *                                 presence signal every Leadwright surface keys on)
 *   - symlinked final component -> `symlink` (O_NOFOLLOW, one fd, no TOCTOU;
 *                                 Windows has no O_NOFOLLOW, so there an lstat
 *                                 before the open refuses it — a narrow
 *                                 lstat-then-open window, the same check the
 *                                 pre-B1 org-chart reader made everywhere)
 *   - zero-length file        -> `empty` (Leadwright's schema: a lost write,
 *                                 never an empty store)
 *   - not JSON / schema fails -> `invalid`, naming the JSON path and why
 *                                 (only the consumed slice — schemaVersion +
 *                                 assistants — is validated; see validateParsed)
 *   - newer `schemaVersion`   -> `unsupported_version`, naming the version
 *                                 (checked before the schema so a newer file
 *                                 is refused by name, not as a vague mismatch)
 *
 * mtime cache: the parsed, validated result is cached per absolute path and keyed by the file's (mtimeMs,
 * ctimeMs, size, ino). A read whose fstat matches returns the cached result without reading or parsing the
 * bytes; any change re-reads. Failures are cached the same way, so a broken file is not re-parsed on every
 * request either. Leadwright writes by tmp+rename, so a new write is a new inode (a new key in one mtime tick).
 * WU B2: (1) racy-git rule — a file modified within RACY_WINDOW_MS of the read is never cached, so two
 * same-size in-place writes in one timestamp tick cannot share a key; (2) only the consumed slices
 * (schemaVersion + assistants; outputs since WU 14B; items since WU 10; watchedBy since WU 11) are kept, so message bodies and runtime are never held;
 * (3) an open failing with EPERM/EBUSY/EACCES while Leadwright renames the file is retried briefly (~150 ms in all)
 * before it is `read_failed`; (4) a `read_failed` detail is the error CODE only, never Node's message with its path.
 */

import { closeSync, constants as fsConstants, fstatSync, lstatSync, openSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import type { LearningFocus } from "./learning-focus.js";
import { SchemaValidator, findUnsupportedKeywords } from "./json-schema-subset.js";
import { itemsSlice, type LeadwrightItem } from "./leadwright-state-items.js";
import { outputsSlice, type LeadwrightOutput } from "./leadwright-state-outputs.js";
import { watchedBySlice, type LeadwrightWatch } from "./leadwright-state-watched-by.js";

export const LEADWRIGHT_STATE_FILE = "leadwright.json";
export const LEADWRIGHT_STATE_SCHEMA_VERSION = 1;

export type AssistantStage = "watches" | "proposes" | "acts";
export type AssistantStatus = "active" | "inactive" | "archived";

export type AssistantWake =
  | { schedule: string }
  | { event: { type: "output_approved"; from: string } | { type: string } };

/** One assistant record — the fields this repo reads. The schema carries
 *  more (budget, trustApprovals, roots, …); they stay on the object. */
export interface LeadwrightAssistant {
  rev: number;
  name: string;
  skill: string;
  watcherFocus?: string;
  learningFocus?: LearningFocus;
  schedules?: AssistantSchedules;
  setupSuggestions?: SetupSuggestion[];
  reports_to: string | null;
  stage?: AssistantStage;
  wake: AssistantWake;
  output: { name: string; check?: string };
  approver?: string;
  status: AssistantStatus;
  statusBeforeArchive?: "active" | "inactive";
  learnings_path: string;
  max_concurrent_tasks: number;
  model: string;
  [key: string]: unknown;
}

export interface LeadwrightState {
  schemaVersion: 1;
  assistants?: Record<string, LeadwrightAssistant>;
  localObservers?: Record<string, true>;
  /** WU 14B / WU 10 / WU 11: each validated on its own (`leadwright-state-{outputs,items,watched-by}.ts`); broken -> `*Invalid`. */
  outputs?: Record<string, LeadwrightOutput>;
  outputsInvalid?: string;
  items?: Record<string, LeadwrightItem>;
  itemsInvalid?: string;
  watchedBy?: Record<string, LeadwrightWatch>;
  watchedByInvalid?: string;
  /** Only the identity and learning flag of a daemon-created wake, for launch proof. */
  wakeTaskModels?: Record<string, { assistant: string; learning: boolean }>;
  // Outside the validated slices: typed `unknown`, validate before use (doubt review).
  messages?: unknown;
  runtime?: unknown;
}

export type LeadwrightStateFailure =
  | { ok: false; reason: "absent" }
  | { ok: false; reason: "symlink" }
  | { ok: false; reason: "empty" }
  | { ok: false; reason: "invalid"; detail: string }
  | { ok: false; reason: "unsupported_version"; detail: string }
  | { ok: false; reason: "read_failed"; detail: string };

export type LeadwrightStateResult = { ok: true; state: LeadwrightState } | LeadwrightStateFailure;

/** Errors an open may hit while a rename replaces the file on Windows. */
const TRANSIENT_OPEN_CODES = new Set(["EPERM", "EBUSY", "EACCES"]);
/** Pauses between open attempts: 4 attempts, ~150 ms worst case in all. */
export const OPEN_RETRY_DELAYS_MS = [20, 50, 80];
/** A file modified less than this long before it was read is not cached. */
export const RACY_WINDOW_MS = 2_000;

function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function errorCode(err: unknown): string {
  const code = (err as NodeJS.ErrnoException)?.code;
  return typeof code === "string" ? code : "unknown";
}

export interface LeadwrightStateReadDeps {
  /** Test seam for the O_NOFOLLOW open (e.g. simulate ELOOP). */
  openSync?: typeof openSync;
  /** Test seam for the platform's O_NOFOLLOW flag (undefined on Windows). */
  noFollowFlag?: number | undefined;
  /** Test seam for the lstat fallback used when there is no O_NOFOLLOW. */
  lstatSync?: (p: string) => { isSymbolicLink(): boolean };
  /** Test seam — the parse step; a spy here proves the mtime cache. */
  parse?: (raw: string) => unknown;
  /** Test seam — the pause between open attempts. */
  sleep?: (ms: number) => void;
  /** Test seam — the clock the racy-git rule compares the mtime with. */
  nowMs?: () => number;
}

const SCHEMA_PATH = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "vendor",
  "leadwright",
  "leadwright-state.schema.json",
);

let validator: SchemaValidator | undefined;

export function getValidator(): SchemaValidator {
  if (!validator) {
    const schema = JSON.parse(readFileSync(SCHEMA_PATH, "utf8")) as Record<string, unknown>;
    const unsupported = findUnsupportedKeywords(schema);
    if (unsupported.length > 0) {
      throw new Error(
        `leadwright-state.schema.json uses keywords this reader does not validate: ${unsupported.join(", ")}`,
      );
    }
    validator = new SchemaValidator(schema);
  }
  return validator;
}

interface CacheEntry {
  key: string;
  result: LeadwrightStateResult;
}

const cache = new Map<string, CacheEntry>();

/** Test-only: drop every cached entry. */
export function resetLeadwrightStateCache(): void {
  cache.clear();
}

export function leadwrightStatePath(leadsRoot: string): string {
  return path.join(leadsRoot, LEADWRIGHT_STATE_FILE);
}

/**
 * Leadwright removed the assistant field `allowed_tools` from its schema, and the schema closes the assistant
 * record, so a state file written before that still carries it and would fail validation. The field has no
 * meaning here, so it is dropped before validation; any other unknown field is still refused.
 */
function withoutRemovedAssistantFields(assistants: unknown): unknown {
  if (typeof assistants !== "object" || assistants === null || Array.isArray(assistants)) return assistants;
  // Object.fromEntries defines own properties, so an id such as "__proto__" stays an entry the schema can refuse.
  return Object.fromEntries(
    Object.entries(assistants).map(([id, record]) => {
      if (typeof record === "object" && record !== null && !Array.isArray(record) && Object.hasOwn(record, "allowed_tools")) {
        const { allowed_tools: _removed, ...rest } = record as Record<string, unknown>;
        return [id, rest];
      }
      return [id, record];
    }),
  );
}

function validateParsed(parsed: unknown): LeadwrightStateResult {
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return { ok: false, reason: "invalid", detail: "/: expected an object" };
  }
  const version = (parsed as { schemaVersion?: unknown }).schemaVersion;
  if (typeof version === "number" && version > LEADWRIGHT_STATE_SCHEMA_VERSION) {
    return {
      ok: false,
      reason: "unsupported_version",
      detail: `schemaVersion ${version} is newer than the supported ${LEADWRIGHT_STATE_SCHEMA_VERSION}`,
    };
  }
  // Validate only the slice this repo consumes (schemaVersion + assistants)
  // against the vendored schema. The rest of the file (outputs, messages,
  // items, watchedBy, runtime, a future top-level key) is Leadwright's own
  // business: nearly every object in the schema is closed, so validating the
  // whole document would blank every Org page on any additive Leadwright
  // change to a subtree this repo never reads (internal architecture review).
  const doc = parsed as Record<string, unknown>;
  const slice: Record<string, unknown> = { schemaVersion: doc.schemaVersion };
  if ("assistants" in doc) slice.assistants = withoutRemovedAssistantFields(doc.assistants);
  if ("localObservers" in doc) slice.localObservers = doc.localObservers;
  let verdict;
  try {
    verdict = getValidator().validate(slice);
  } catch {
    // The vendored schema did not load or compile: an environment problem,
    // named without the absolute path the error message would carry.
    return { ok: false, reason: "read_failed", detail: "schema_unavailable" };
  }
  if (!verdict.ok) {
    return { ok: false, reason: "invalid", detail: `${verdict.path}: ${verdict.message}`.slice(0, 300) };
  }
  if ("outputs" in doc) Object.assign(slice, outputsSlice(getValidator(), doc.schemaVersion, doc.outputs));
  if ("items" in doc) Object.assign(slice, itemsSlice(getValidator(), doc.schemaVersion, doc.items)); // WU 10
  if ("watchedBy" in doc) Object.assign(slice, watchedBySlice(getValidator(), doc.schemaVersion, doc.watchedBy)); // WU 11
  // Keep only the wake identity and purpose. Malformed or missing entries
  // cannot authorize an opted-in wake; unrelated runtime content stays private.
  const runtime = doc.runtime as { wakeTasks?: unknown } | undefined;
  if (runtime && typeof runtime.wakeTasks === "object" && runtime.wakeTasks !== null && !Array.isArray(runtime.wakeTasks)) {
    const entries = Object.entries(runtime.wakeTasks).flatMap(([id, raw]) => {
      const wake = raw as { assistant?: unknown; learning?: unknown } | null;
      return /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(id) && wake && typeof wake.assistant === "string" &&
        /^[a-z0-9][a-z0-9-]*$/.test(wake.assistant) && (wake.learning === undefined || typeof wake.learning === "boolean")
        ? [[id, { assistant: wake.assistant, learning: wake.learning === true }]] : [];
    });
    slice.wakeTaskModels = Object.fromEntries(entries);
  }
  // Cached and shared by every caller: frozen so no caller can poison the cache (external code review).
  return { ok: true, state: deepFreeze(slice) as unknown as LeadwrightState };
}

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

/**
 * Reads, validates and caches `<leadsRoot>/leadwright.json`. Never throws.
 */
export function readLeadwrightState(leadsRoot: string, deps: LeadwrightStateReadDeps = {}): LeadwrightStateResult {
  const open = deps.openSync ?? openSync;
  const target = leadwrightStatePath(leadsRoot);
  const noFollow = "noFollowFlag" in deps ? deps.noFollowFlag : fsConstants.O_NOFOLLOW;

  const sleep = deps.sleep ?? sleepSync;
  let fd: number | undefined;
  for (let attempt = 0; fd === undefined; attempt++) {
    try {
      if (noFollow === undefined && (deps.lstatSync ?? lstatSync)(target).isSymbolicLink()) {
        return { ok: false, reason: "symlink" };
      }
      // O_NONBLOCK (POSIX): a FIFO planted at the path must not block the event
      // loop in open(); the fstat below then refuses it as not a regular file.
      fd = open(target, fsConstants.O_RDONLY | (noFollow ?? 0) | (fsConstants.O_NONBLOCK ?? 0));
    } catch (err) {
      const code = errorCode(err);
      if (code === "ENOENT") {
        cache.delete(target);
        return { ok: false, reason: "absent" };
      }
      if (code === "ELOOP") return { ok: false, reason: "symlink" };
      if (TRANSIENT_OPEN_CODES.has(code) && attempt < OPEN_RETRY_DELAYS_MS.length) {
        sleep(OPEN_RETRY_DELAYS_MS[attempt]);
        continue;
      }
      return { ok: false, reason: "read_failed", detail: code };
    }
  }

  try {
    // bigint: nanosecond times and a full-precision NTFS file id, so two quick
    // same-size rewrites cannot collide on a rounded key (doubt review).
    const st = fstatSync(fd, { bigint: true });
    if (!st.isFile()) return { ok: false, reason: "invalid", detail: "/: not a regular file" };
    const key = `${st.mtimeNs}:${st.ctimeNs}:${st.size}:${st.ino}`;
    const hit = cache.get(target);
    if (hit && hit.key === key) return hit.result;

    let result: LeadwrightStateResult;
    if (st.size === 0n) {
      result = { ok: false, reason: "empty" };
    } else {
      // A leading BOM is NOT stripped: leadwright.json is machine-written by
      // Leadwright's JSON.stringify, so a BOM means something else wrote it,
      // and it reads as `invalid` like any other malformed file
      // (beat-register-confidence-probes Round 4).
      const raw = readFileSync(fd, "utf8");
      let parsed: unknown;
      try {
        parsed = (deps.parse ?? JSON.parse)(raw);
        result = validateParsed(parsed);
      } catch (err) {
        // Only the position reaches the browser: the parser's message can
        // quote file content, and the file holds message bodies (plan review).
        const position = /position \d+/.exec(String(err))?.[0];
        result = { ok: false, reason: "invalid", detail: position ? `not JSON (at ${position})` : "not JSON" };
      }
    }
    // `read_failed` describes the environment (e.g. the vendored schema did not
    // load), not this file: never pin it to the file's identity (doubt review).
    // A racily-clean file (modified within RACY_WINDOW_MS of this read) is not
    // cached either: a second same-size write in the same tick would share its key.
    const racy = (deps.nowMs ?? Date.now)() - Number(st.mtimeMs) < RACY_WINDOW_MS;
    if (!racy && (result.ok || result.reason !== "read_failed")) cache.set(target, { key, result });
    return result;
  } catch (err) {
    return { ok: false, reason: "read_failed", detail: errorCode(err) };
  } finally {
    try {
      closeSync(fd);
    } catch {
      /* a failed close must not turn a result into a throw ("never throws") */
    }
  }
}
