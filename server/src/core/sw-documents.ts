/*
 * sw-documents.ts — the documents of a Shipwright 2.0 project (FR-01.60): the
 * catalogue from `python -m sw show --documents` and one document's text from
 * `python -m sw show --document=ID`. The WebUI reads no 2.0 file itself; an ID
 * comes from the catalogue, never from a file name or a request alone.
 */

import { defaultCliChildSpawn, type CliChildSpawnFn } from "./cli-child-spawn.js";
import type { ShipsLogDocRow, ShipsLogDocsBundle } from "./shipslog-docs-types.js";
import { createSwCommandCache } from "./sw-command-cache.js";
import { createSwDocumentStore, type SwDocumentStore } from "./sw-document-store.js";
import { parseSwGrade, SW_GRADE_ARGS } from "./sw-grade.js";
import { hasSwEntry } from "./shipwright-version.js";

/** A 2.0 document's row path: this prefix, the catalogue ID and a text extension; no file name on Windows holds a colon. */
export const SW_DOC_PREFIX = "sw-document:";
const CATALOGUE_ARGS: readonly string[] = ["show", "--documents"];
/** Read after server start, so the first page that wants them finds them; a change's text is read when opened. */
const PRIMED_IDS = ["audit", "matrix"];
/** Plain line output, which a Markdown renderer would run together. */
const PLAIN_TEXT_IDS = new Set(["audit", "event-log", "decisions", "decisions-all"]);

interface Entry {
  id: string;
  group: string;
  label: string;
  date: string | null;
}

export const swDocPath = (id: string): string => `${SW_DOC_PREFIX}${id}.${PLAIN_TEXT_IDS.has(id) ? "txt" : "md"}`;

/** The catalogue ID behind a row path; null for any other path. */
export function swDocId(relPath: string): string | null {
  if (!relPath.startsWith(SW_DOC_PREFIX)) return null;
  return relPath.slice(SW_DOC_PREFIX.length).replace(/\.(md|txt)$/, "");
}

const FIXED: Record<string, [group: string, label: string]> = {
  intent: ["requirements", "Intent"],
  overview: ["requirements", "Product overview"],
  guide: ["guidance", "Shared guide"],
  decisions: ["decisions", "Decisions in force"],
  "decisions-all": ["decisions", "All decisions"],
  matrix: ["compliance", "Traceability matrix"],
  "event-log": ["compliance", "Event log"],
  audit: ["compliance", "Audit report"],
};

/** List and label of an unavailable entry; null when it names no single document. */
function unavailableEntry(id: string): { group: string; label: string } | null {
  if (id.startsWith("change:")) return { group: "changes", label: id.slice("change:".length) };
  if (id.startsWith("capability:")) return { group: "requirements", label: id.slice("capability:".length) };
  return Object.hasOwn(FIXED, id) ? { group: FIXED[id][0], label: FIXED[id][1] } : null;
}

export function parseCatalogue(stdout: string): Entry[] {
  let value: { schema_version?: unknown; documents?: unknown; unavailable?: unknown };
  try {
    value = JSON.parse(stdout) as typeof value;
  } catch {
    throw new Error("The document command did not print JSON.");
  }
  if (value?.schema_version !== 1 || !Array.isArray(value.documents)) {
    throw new Error("The document catalogue is not in the expected shape.");
  }
  const entries: Entry[] = [];
  for (const d of value.documents as Array<Partial<Entry>>) {
    if (typeof d?.id !== "string" || typeof d.group !== "string" || typeof d.label !== "string") continue;
    entries.push({ id: d.id, group: d.group, label: d.label, date: typeof d.date === "string" ? d.date : null });
  }
  // A document the command could not date or read stays listed; opening it says why.
  for (const d of Array.isArray(value.unavailable) ? (value.unavailable as Array<{ id?: unknown }>) : []) {
    if (typeof d?.id !== "string" || entries.some((e) => e.id === d.id)) continue;
    const known = unavailableEntry(d.id);
    if (known) entries.push({ id: d.id, date: null, ...known });
  }
  return entries;
}

/** The catalogue in the four lists the Documents panel already has. */
export function swDocsBundle(entries: Entry[]): ShipsLogDocsBundle {
  const rows = (...groups: string[]): ShipsLogDocRow[] =>
    groups.flatMap((g) =>
      entries.filter((e) => e.group === g).map((e) => ({ path: swDocPath(e.id), label: e.label, when: e.date })),
    );
  // Newest first, undated last, as the 1.0 list.
  const iterateSpecs = rows("changes").sort(
    (a, b) => (b.when ?? "").localeCompare(a.when ?? "") || a.label.localeCompare(b.label),
  );
  return {
    requirements: rows("requirements"),
    iterateSpecs,
    agentDocs: rows("decisions", "guidance"),
    compliance: rows("compliance"),
    pendingDocUpdates: [],
    skippedDocUpdates: 0,
    pendingDocUpdatesUnreadable: false,
  };
}

export interface SwDocuments {
  bundle(projectPath: string): Promise<ShipsLogDocsBundle>;
  /** Null when the catalogue has no such ID. */
  text(projectPath: string, id: string): Promise<string | null>;
  /** The last good output of a reading `sw` command; `keepFailure`: a failure without one is kept a minute. */
  read(projectPath: string, args: readonly string[], keepFailure?: boolean): Promise<string>;
  /** True while the catalogue from before the server start is served and its first read has not ended. */
  kept(projectPath: string): boolean;
  /** Reads catalogue, grade, audit and matrix one after another, as long as `wanted` says so. */
  prime(projectPath: string, wanted: () => boolean): void;
  /** Drops everything kept for a project, on disk too. */
  forget(projectPath: string): void;
}

/** An output that may replace the last good one and be kept. */
function accepts(args: readonly string[], output: string): boolean {
  if (args[0] === SW_GRADE_ARGS[0]) return parseSwGrade(output).status !== "invalid";
  if (args[1] !== CATALOGUE_ARGS[1]) return true;
  try {
    parseCatalogue(output);
    return true;
  } catch {
    return false;
  }
}

export function createSwDocuments(
  opts: {
    spawn?: CliChildSpawnFn;
    now?: () => number;
    hasEntry?: (projectPath: string) => boolean;
    store?: SwDocumentStore;
  } = {},
): SwDocuments {
  const hasEntry = opts.hasEntry ?? hasSwEntry;
  const cache = createSwCommandCache({
    spawn: opts.spawn ?? defaultCliChildSpawn,
    now: opts.now ?? Date.now,
    hasEntry,
    accepts,
    store: opts.store,
  });
  let priming: Promise<unknown> = Promise.resolve();

  const catalogue = async (cwd: string): Promise<Entry[]> => parseCatalogue(await cache.run(cwd, CATALOGUE_ARGS));

  async function text(cwd: string, id: string): Promise<string | null> {
    let entries = await catalogue(cwd);
    if (!entries.some((e) => e.id === id)) {
      // A kept catalogue may predate the document: wait for the read that is running.
      const running = cache.pending(cwd, CATALOGUE_ARGS);
      if (running) entries = parseCatalogue(await running);
      if (!entries.some((e) => e.id === id)) return null;
    }
    return cache.run(cwd, ["show", `--document=${id}`]);
  }

  /** The run a read started, or the kept answer when none is due. */
  const settle = async (cwd: string, args: readonly string[], keepFailure = false): Promise<void> => {
    const answer = cache.run(cwd, args, keepFailure);
    await (cache.pending(cwd, args) ?? answer);
  };

  async function primeProject(cwd: string, wanted: () => boolean): Promise<void> {
    const steps: Array<() => Promise<void>> = [
      () => settle(cwd, CATALOGUE_ARGS),
      () => settle(cwd, SW_GRADE_ARGS, true),
      ...PRIMED_IDS.map((id) => async () => {
        if ((await catalogue(cwd)).some((e) => e.id === id)) await settle(cwd, ["show", `--document=${id}`]);
      }),
    ];
    for (const step of steps) {
      if (!hasEntry(cwd) || !wanted()) return;
      // A read that fails is tried again when someone asks.
      await step().catch(() => {});
    }
  }

  return {
    bundle: async (cwd) => swDocsBundle(await catalogue(cwd)),
    text,
    read: cache.run,
    kept: (cwd) => cache.kept(cwd, CATALOGUE_ARGS),
    prime(cwd, wanted) {
      priming = priming.then(() => primeProject(cwd, wanted)).catch(() => {});
    },
    forget: cache.forget,
  };
}

let shared: SwDocuments | null = null;

/** One cache for the panel and the viewer. */
export function getSharedSwDocuments(): SwDocuments {
  shared ??= createSwDocuments({ store: createSwDocumentStore() });
  return shared;
}
