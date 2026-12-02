/*
 * core/mission-context/fold-map.ts — resolve an FR id to its SURVIVING parent
 * (CONTRACT §3.1 / §6; prereq PR #287).
 *
 * The 2026-07-17 taxonomy cleanup folded 37 endpoint/delta rows into their
 * owning capability and recorded the aliases in `## FR-Fold-Map`. Historical
 * `affected_frs` values and source `@fr` tags still name the FOLDED ids — that
 * was deliberate (finer provenance), so every consumer must resolve through the
 * map before display. The canonical example, and AC2 of this slice:
 *   FR-01.44 (terminal appearance)  →  FR-01.28 (Embedded terminal)
 *
 * Honesty rule (§3.1, last clause): an id in NEITHER the table nor the map is
 * shown RAW — never blanked, never silently dropped. A missing name is a
 * display gap; a vanished requirement id would be a lie about what the run did.
 *
 * BOTH ids survive resolution (`originalFrId` + `displayFrId`) so the UI can
 * say "FR-01.28 — mapped from FR-01.44" instead of quietly rewriting history.
 */

import { existsSync } from "node:fs";
import path from "node:path";

import { readBoundedFile } from "./fs-read.js";

import { pathGuard } from "../path-guard.js";
import type { FrRow } from "./types.js";

/** The adopted spec, relative to the project root. Constant — no user segment. */
export const SPEC_REL_PARTS = [".shipwright", "planning", "01-adopted", "spec.md"];

/** Hard cap on spec.md — bounds a corrupt/huge file (CONTRACT §11). */
const MAX_SPEC_BYTES = 4 * 1024 * 1024;

/** `FR-01.66` — the immutable id grammar. */
const FR_ID_RE = /^FR-\d{2}\.\d{2,3}$/;

export function isFrId(v: unknown): v is string {
  return typeof v === "string" && FR_ID_RE.test(v);
}

export interface FrEntry {
  id: string;
  area: string | null;
  name: string | null;
  description: string | null;
}

export interface FoldMap {
  /** Surviving capability rows, keyed by id. */
  entries: Map<string, FrEntry>;
  /** folded id → parent id (one hop; `resolveFr` follows the chain). */
  folds: Map<string, string>;
  /** True when spec.md was found and parsed — false means "resolve raw". */
  loaded: boolean;
}

const EMPTY_MAP: FoldMap = { entries: new Map(), folds: new Map(), loaded: false };

/** Strip markdown code ticks + whitespace from a table cell. */
function cell(s: string): string {
  return s.replace(/`/g, "").trim();
}

/** Keep the adopted row's user-facing capability sentence, not its markup or changelog. */
function readableDescription(value: string | undefined): string | null {
  if (!value) return null;
  const leading = value.split(/<br\s*\/?>/i, 1)[0];
  const text = leading
    .replace(/\*\*/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
  return text || null;
}

/** Column indexes of one FR table; `-1` = the table has no such column. */
interface FrColumns {
  id: number;
  area: number;
  name: number;
  description: number;
}

/** Today's positional shape (| ID | Area | Name | Priority | Description | …), used
 *  for header-less rows — keeps output unchanged for tables without a header. */
const DEFAULT_COLUMNS: FrColumns = { id: 0, area: 1, name: 2, description: 4 };

/** Header cell → column indexes, or null when the row is not an FR-table header.
 *  Matched by NAME (case-insensitive); `Capability`, `Priority` and any unknown
 *  column are simply not looked up, so they can sit anywhere. */
function columnsOfHeader(cols: readonly string[]): FrColumns | null {
  const lower = cols.map((c) => c.replace(/\*\*/g, "").trim().toLowerCase());
  const id = lower.indexOf("id");
  if (id < 0) return null;
  const area = lower.indexOf("area");
  const name = lower.indexOf("name");
  const description = lower.indexOf("description");
  if (area < 0 && name < 0 && description < 0) return null;
  // A field the header does not name (renamed / decorated column) keeps today's
  // position instead of vanishing, so only a NAMED column ever moves a read.
  return {
    id,
    area: area >= 0 ? area : DEFAULT_COLUMNS.area,
    name: name >= 0 ? name : DEFAULT_COLUMNS.name,
    description: description >= 0 ? description : DEFAULT_COLUMNS.description,
  };
}

/**
 * Parse the FR table rows + the `## FR-Fold-Map` alias table out of spec.md.
 *
 * Both are pipe tables, distinguished by shape rather than by position: a
 * row whose Area cell (2nd column when there is no header) holds another FR id
 * is a fold row, any other FR row is a capability row. That keeps the parser stable if the sections move.
 *
 * Capability-row cells are read by HEADER NAME (ID / Area / Name / Description),
 * so an optional `Capability` column or any unknown column, anywhere, cannot
 * shift them. Rows with no header above them fall back to today's positions.
 */
export function parseFoldMap(specText: string): FoldMap {
  const entries = new Map<string, FrEntry>();
  const folds = new Map<string, string>();
  let columns: FrColumns = DEFAULT_COLUMNS;

  for (const line of specText.split(/\r?\n/)) {
    if (!line.startsWith("|")) {
      columns = DEFAULT_COLUMNS; // the table ended; its header no longer applies
      continue;
    }
    const cols = line.split("|").slice(1, -1).map(cell);
    if (cols.length < 2) continue;
    const header = columnsOfHeader(cols);
    if (header) {
      columns = header;
      continue;
    }
    const first = cols[columns.id] ?? "";
    if (!isFrId(first)) continue;

    // NB: use the regex, not the `v is string` predicate — the predicate would
    // narrow this already-string cell to `never` in the else branch.
    // A fold row has an FR id where an Area code would be (2nd column by default).
    const second: string = cols[columns.area] ?? "";
    if (FR_ID_RE.test(second)) {
      // Fold row: | `FR-01.44` | `FR-01.28` | delta | description |
      folds.set(first, second);
    } else if (cols.length >= 3) {
      // Capability row: | FR-01.66 | TSK | Mission view (live session) | … |
      const at = (i: number): string | undefined => cols[i];
      const area = at(columns.area) ?? "";
      const name = at(columns.name) ?? "";
      entries.set(first, {
        id: first,
        area: area.length > 0 && area.length <= 8 ? area : null,
        name: name.length > 0 ? name : null,
        description: readableDescription(at(columns.description)),
      });
    }
  }

  return { entries, folds, loaded: entries.size > 0 || folds.size > 0 };
}

interface CacheEntry {
  map: FoldMap;
  mtimeMs: number;
}
const cache = new Map<string, CacheEntry>();

/**
 * Load (and mtime-cache) the fold map for a project root. A missing or
 * unreadable spec.md yields an EMPTY map with `loaded: false`, which makes
 * `resolveFr` echo ids raw — the honest degradation, never a blank.
 */
export function loadFoldMap(projectRoot: string): FoldMap {
  const guard = pathGuard(projectRoot, SPEC_REL_PARTS.join("/"));
  if (!guard.ok || !existsSync(guard.absolute)) return EMPTY_MAP;

  // ONE atomic read: the mtime used as the cache key describes exactly the
  // bytes parsed below, so the cache can never key a different revision than
  // the map it holds (CodeQL js/file-system-race).
  const read = readBoundedFile(guard.absolute, MAX_SPEC_BYTES);
  if (!read) return EMPTY_MAP;

  const hit = cache.get(guard.absolute);
  if (hit && hit.mtimeMs === read.mtimeMs) return hit.map;

  const map = parseFoldMap(read.text);
  const mtimeMs = read.mtimeMs;
  if (cache.size > 32) cache.clear();
  cache.set(guard.absolute, { map, mtimeMs });
  return map;
}

/** Test-only cache reset. */
export function _clearFoldMapCache(): void {
  cache.clear();
}

/** Bound the alias chain — a malformed map must not spin (A→B→A). */
const MAX_FOLD_HOPS = 8;

/**
 * Resolve one FR id to its display row. Follows a fold CHAIN (a folded id whose
 * parent was itself later folded) with a hop bound and cycle detection; on a
 * cycle it stops at the last id reached rather than throwing.
 */
export function resolveFr(map: FoldMap, originalFrId: string): FrRow {
  const original = originalFrId.trim();
  let current = original;
  const seen = new Set<string>([current]);

  for (let hop = 0; hop < MAX_FOLD_HOPS; hop++) {
    const next = map.folds.get(current);
    if (!next || seen.has(next)) break;
    seen.add(next);
    current = next;
  }

  const entry = map.entries.get(current) ?? null;
  return {
    originalFrId: original,
    displayFrId: current,
    name: entry?.name ?? null,
    area: entry?.area ?? null,
    description: entry?.description ?? null,
    sourceAnchor: `fr-${current.slice(3).replace(".", "")}`,
    // Only set when the fold actually MOVED the id — never a self-reference.
    mappedFrom: current !== original ? original : null,
  };
}

/** Resolve a list, dropping non-FR-shaped junk but keeping unknown-but-valid ids raw. */
export function resolveFrList(map: FoldMap, ids: readonly string[]): FrRow[] {
  const out: FrRow[] = [];
  const seenDisplay = new Set<string>();
  for (const id of ids) {
    if (!isFrId(id)) continue;
    const row = resolveFr(map, id);
    // Two folded ids can collapse onto the same parent — keep the first, so the
    // rail does not repeat a capability.
    if (seenDisplay.has(row.displayFrId)) continue;
    seenDisplay.add(row.displayFrId);
    out.push(row);
  }
  return out;
}

/** Absolute path to the adopted spec (for sourceRev mtime probing). */
export function specPath(projectRoot: string): string {
  return path.join(projectRoot, ...SPEC_REL_PARTS);
}
