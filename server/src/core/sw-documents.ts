/*
 * sw-documents.ts — the documents of a Shipwright 2.0 project (FR-01.60): the
 * catalogue from `python -m sw show --documents` and one document's text from
 * `python -m sw show --document=ID`. The WebUI reads no 2.0 file itself; an ID
 * comes from the catalogue, never from a file name or a request alone.
 */

import { defaultCliChildSpawn, type CliChildSpawnFn } from "./cli-child-spawn.js";
import type { ShipsLogDocRow, ShipsLogDocsBundle } from "./shipslog-docs-types.js";
import { SW_MISSING_REASON } from "./sw-board.js";
import { hasSwEntry } from "./shipwright-version.js";
import { runSw, SW_STATUS_TTL_MS } from "./sw-status-reader.js";

/** A 2.0 document's row path: this prefix, the catalogue ID and a text extension; no file name on Windows holds a colon. */
export const SW_DOC_PREFIX = "sw-document:";
const SW_DOC_TIMEOUT_MS = 60_000;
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
  // A change the command could not date or read stays listed; opening it says why.
  for (const d of Array.isArray(value.unavailable) ? (value.unavailable as Array<{ id?: unknown }>) : []) {
    if (typeof d?.id !== "string" || !d.id.startsWith("change:") || entries.some((e) => e.id === d.id)) continue;
    entries.push({ id: d.id, group: "changes", label: d.id.slice("change:".length), date: null });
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
}

export function createSwDocuments(
  opts: {
    spawn?: CliChildSpawnFn;
    now?: () => number;
    hasEntry?: (projectPath: string) => boolean;
  } = {},
): SwDocuments {
  const spawn = opts.spawn ?? defaultCliChildSpawn;
  const now = opts.now ?? Date.now;
  const hasEntry = opts.hasEntry ?? hasSwEntry;
  // Keyed by project and argument; concurrent and repeated requests share one run.
  // `until` is set when the run has finished, so a slow one is never started twice.
  const cache = new Map<string, { until: number; result: Promise<string> }>();

  function run(cwd: string, arg: string): Promise<string> {
    if (!hasEntry(cwd)) return Promise.reject(new Error(SW_MISSING_REASON));
    const key = `${cwd}\n${arg}`;
    const hit = cache.get(key);
    if (hit && now() < hit.until) return hit.result;
    for (const [k, v] of cache) if (now() >= v.until) cache.delete(k);
    const result = runSw(cwd, ["-m", "sw", "show", arg], "document command", spawn, SW_DOC_TIMEOUT_MS);
    const entry = { until: Infinity, result };
    cache.set(key, entry);
    result.then(
      () => (entry.until = now() + SW_STATUS_TTL_MS),
      () => cache.delete(key),
    );
    return result;
  }

  const catalogue = async (cwd: string): Promise<Entry[]> => parseCatalogue(await run(cwd, "--documents"));

  return {
    bundle: async (cwd) => swDocsBundle(await catalogue(cwd)),
    async text(cwd, id) {
      if (!(await catalogue(cwd)).some((e) => e.id === id)) return null;
      return run(cwd, `--document=${id}`);
    },
  };
}

let shared: SwDocuments | null = null;

/** One cache for the panel and the viewer. */
export function getSharedSwDocuments(): SwDocuments {
  shared ??= createSwDocuments();
  return shared;
}
