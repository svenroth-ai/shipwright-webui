/*
 * doc-routing.ts — the doc-inbox routing records (agent-docs B1), read-only. TS
 * twin of the record shape in shipwright `shared/scripts/lib/doc_inbox.py`.
 *
 * At a release every waiting note gets its own record
 *
 *     .shipwright/agent_docs/decision-drops/routing/<target>--<key>--<wt8>--<nonce8>.json
 *     { file, target, run_key, answer (rule|check|constitution|delete), answered_by, applied }
 *
 * A record starts unanswered (`answer: ""`, with the note's text and a proposal)
 * and is answered by the operator or the note panel. Once applied the note's
 * line sits under `## Rules` with no run anchor. An applied record may still hold
 * the note's text until it is swept, but the line actually filed can differ (an
 * edited rule text, a check mark), so a text is deliberately NOT shown: the record
 * is the trace of WHICH run's note went WHERE. `text` is returned only so a caller
 * can bind an answer to the note it was given for (the producer applies an answer
 * only when the text still matches); it is never rendered.
 *
 * Anything that is not the shape is SKIPPED and counted, never thrown. An
 * unanswered record is the normal waiting state: not listed, not counted.
 * Nothing here writes. Records of other runs are never read.
 */

import { lstatSync, readdirSync } from "node:fs";
import path from "node:path";

import { readBoundedFile } from "./mission-context/fs-read.js";
import { TARGETS, type BulletTarget } from "./doc-bullets.js";
import { sanitizeKey } from "./event-log-assemble.js";
import { pathGuard } from "./path-guard.js";

export const ROUTING_REL = ".shipwright/agent_docs/decision-drops/routing";
/** The Python `ANSWERS`. */
export const ROUTING_ANSWERS = ["rule", "check", "constitution", "delete"] as const;
export type RoutingAnswer = (typeof ROUTING_ANSWERS)[number];
export type RoutingTarget = BulletTarget;

/** A record is named after its note (`.md` becomes `.json`): the bullet grammar of `doc-bullets.ts`. */
const NAME = /^(architecture|conventions|learnings)--([A-Za-z0-9._-]{1,80})--([0-9a-f]{8})--([0-9a-f]{8})\.json$/;
/** A record holds one note (<= 600 chars) and a proposal; 64 KB is headroom. */
const MAX_RECORD_BYTES = 64 * 1024;

export interface RoutingRecord {
  /** The routed note's own file name (`<target>--<key>--…--….md`), as the record says. */
  file: string;
  target: RoutingTarget;
  answer: RoutingAnswer;
  answeredBy: string;
  /** True once the release applied the answer (the note's line is under `## Rules`, or deleted). */
  applied: boolean;
  /** The note text the answer was given for, when the record still holds it. Never rendered. */
  text?: string;
}

export interface RunRouting {
  /** This run's ANSWERED records, in file-name order. */
  records: RoutingRecord[];
  /** This run's record files that are not the shape (counted, never rendered). */
  skipped: number;
  /** The folder exists and could not be read — nothing may read as "none". */
  unreadable: boolean;
}

type Listing = { status: "ok"; dir: string; names: string[]; nonFiles: string[] } | { status: "unreadable" };

function list(projectRoot: string, key: string): Listing {
  const guard = pathGuard(projectRoot, ROUTING_REL);
  if (!guard.ok) return { status: "unreadable" };
  try {
    if (lstatSync(guard.absolute).isSymbolicLink()) return { status: "unreadable" };
    const entries = readdirSync(guard.absolute, { withFileTypes: true })
      .filter((d) => d.name.includes(`--${key}--`) && NAME.test(d.name))
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    return {
      status: "ok",
      dir: guard.absolute,
      names: entries.filter((d) => d.isFile()).map((d) => d.name),
      nonFiles: entries.filter((d) => !d.isFile()).map((d) => d.name),
    };
  } catch (err) {
    return (err as NodeJS.ErrnoException | null)?.code === "ENOENT"
      ? { status: "ok", dir: guard.absolute, names: [], nonFiles: [] }
      : { status: "unreadable" };
  }
}

/** The run's own record file names (for `sourceRev`: an edited file keeps the folder mtime). */
export function runRoutingFiles(projectRoot: string, runId: string): string[] {
  const found = list(projectRoot, sanitizeKey(runId));
  return found.status === "ok" ? [...found.names, ...found.nonFiles] : [];
}

function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() !== "" ? v : null;
}

/** The answered record in `text`; `"waiting"` for an unanswered one; null when it is not the shape. */
function parse(text: string, key: string, name: string): RoutingRecord | "waiting" | "other-run" | null {
  let data: unknown;
  try {
    data = JSON.parse(text.replace(/^﻿+/, ""));
  } catch {
    return null;
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) return null;
  const o = data as Record<string, unknown>;
  // The FILE NAME claims a run; the content is what we believe.
  if (o.run_key !== undefined && o.run_key !== key) return "other-run";
  // A record is named after its note and says so: one that names another note (or target) would
  // hide the wrong pending bullet, so it is not the shape.
  const note = name.replace(/\.json$/, ".md");
  const file = str(o.file);
  if (file !== note || typeof o.target !== "string" || !Object.hasOwn(TARGETS, o.target) || name.split("--")[0] !== o.target) return null;
  if (o.applied !== undefined && typeof o.applied !== "boolean") return null;
  if (typeof o.answer !== "string") return null;
  if (o.answer === "") return "waiting";
  // The producer applies an answer with no `answered_by` (a hand-edited record) and its ledger
  // then says "unknown": only a PRESENT non-string value is not the shape.
  const answeredBy = o.answered_by === undefined || o.answered_by === "" ? "unknown" : str(o.answered_by);
  if (!answeredBy || o.run_key !== key) return null;
  if (!(ROUTING_ANSWERS as readonly unknown[]).includes(o.answer)) return null;
  return {
    file,
    target: o.target as RoutingTarget,
    answer: o.answer as RoutingAnswer,
    answeredBy,
    applied: o.applied === true,
    ...(typeof o.text === "string" ? { text: o.text } : {}),
  };
}

export function readRunRouting(projectRoot: string, runId: string): RunRouting {
  const key = sanitizeKey(runId);
  const found = list(projectRoot, key);
  if (found.status !== "ok") return { records: [], skipped: 0, unreadable: true };
  const out: RunRouting = { records: [], skipped: found.nonFiles.length, unreadable: false };
  for (const name of found.names) {
    const read = readBoundedFile(path.join(found.dir, name), MAX_RECORD_BYTES);
    const parsed = read === null ? null : parse(read.text, key, name);
    if (parsed === null) out.skipped++;
    else if (parsed !== "waiting" && parsed !== "other-run") out.records.push(parsed);
  }
  const ledger = readLedger(found.dir, key);
  if (ledger === "unreadable") out.unreadable = true;
  else {
    out.skipped += ledger.skipped;
    // A leftover record of the same note wins (it may still say `applied: false`); the ledger only adds.
    const have = new Set(out.records.map((r) => r.file));
    for (const r of ledger.records) if (!have.has(r.file)) out.records.push(r);
  }
  return out;
}

/** The release ledger holds a few KB per hundred notes; 8 MB bounds a corrupt one. */
const MAX_LEDGER_BYTES = 8 * 1024 * 1024;
export const LEDGER_NAME = "decided.jsonl";
const NOTE = /^(architecture|conventions|learnings)--([A-Za-z0-9._-]{1,80})--[0-9a-f]{8}--[0-9a-f]{8}\.md$/;

/**
 * `decided.jsonl` (`lib/doc_inbox_ledger.py`): one line per APPLIED note `{file, answer, answered_by, …}`.
 * The release removes the note AND its record when it applies an answer, so this is the durable trace.
 * The run and target come from the note's own name. A line that is not the shape, or whose name is
 * not a note, cannot be told apart from this run's and is counted.
 */
function readLedger(dir: string, key: string): { records: RoutingRecord[]; skipped: number } | "unreadable" {
  const file = path.join(dir, LEDGER_NAME);
  try {
    if (lstatSync(file).isSymbolicLink()) return "unreadable";
  } catch (err) {
    return (err as NodeJS.ErrnoException | null)?.code === "ENOENT" ? { records: [], skipped: 0 } : "unreadable";
  }
  const read = readBoundedFile(file, MAX_LEDGER_BYTES);
  if (read === null) return "unreadable";
  const out = { records: [] as RoutingRecord[], skipped: 0 };
  for (const raw of read.text.split("\n")) {
    if (raw.trim() === "") continue;
    let o: unknown;
    try {
      o = JSON.parse(raw);
    } catch {
      out.skipped++;
      continue;
    }
    const e = typeof o === "object" && o !== null && !Array.isArray(o) ? (o as Record<string, unknown>) : null;
    const m = e && typeof e.file === "string" ? NOTE.exec(e.file) : null;
    if (!m) {
      out.skipped++;
      continue;
    }
    if (m[2] !== key) continue; // another run's note
    const answeredBy = e!.answered_by === undefined || e!.answered_by === "" ? "unknown" : str(e!.answered_by);
    if (!answeredBy || !(ROUTING_ANSWERS as readonly unknown[]).includes(e!.answer)) {
      out.skipped++;
      continue;
    }
    out.records.push({ file: e!.file as string, target: m[1] as RoutingTarget, answer: e!.answer as RoutingAnswer, answeredBy, applied: true });
  }
  return out;
}
