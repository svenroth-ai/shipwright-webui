/*
 * sw-finding-links.ts — which Shipwright 2.0 change was started by "Fix now" on
 * which finding. 2.0 has no place for it and the WebUI writes no 2.0 file, so it
 * is kept in the WebUI's own data folder: `{ <project>: { <finding>: <change> } }`.
 *
 * A link goes once the finding is no longer open, or the project leaves 2.0.
 * Every change is one synchronous read and replace, so no lock is needed within
 * a server; a file that cannot be read or written costs the link, nothing else.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";

import { centralDataRoot } from "./project-data-dir.js";
import { isSwProject, readSwSnapshot, swCardsFor, type SwProject, type SwTaskCard } from "./sw-board.js";
import type { SwSnapshot, SwStatusReader } from "./sw-status-reader.js";

export const SW_FINDING_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

type Stored = Record<string, Record<string, string>>;

export interface SwFindingLinks {
  link(projectId: string, findingId: string, changeId: string): void;
  /** Finding to change of one project. */
  of(projectId: string): Record<string, string>;
  /** Drops what no longer holds; without a good status read nothing is dropped. */
  reconcile(projectId: string, isSw: boolean, snapshot?: SwSnapshot): void;
  /** The board's 2.0 cards, each linked one naming its finding as a 1.0 task does. */
  decorate(projects: SwProject[], cards: SwTaskCard[], reader: SwStatusReader): SwTaskCard[];
  /** The cards of the linked changes alone; a project without a link is not read at all. */
  linkedCards(projects: SwProject[], reader: SwStatusReader): SwTaskCard[];
}

/** The open finding IDs; null while the list cannot be trusted to be complete. */
function openIds(snapshot: SwSnapshot | undefined): Set<string> | null {
  const findings = snapshot?.status?.open_findings;
  if (!snapshot || snapshot.error || !Array.isArray(findings)) return null;
  const ids = findings.map((f) => (f as { id?: unknown; file?: unknown } | null) ?? {});
  if (ids.some((f) => typeof f.id !== "string" || f.file)) return null;
  return new Set(ids.map((f) => f.id as string));
}

export function createSwFindingLinks(file?: string): SwFindingLinks {
  const target = () => file ?? path.join(centralDataRoot(), "sw-finding-links.json");
  let said = false;
  const warnOnce = (text: string): void => {
    if (!said) console.warn(text);
    said = true;
  };
  /** A missing file is empty. Null: it could not be read, so nothing may be written over it. */
  const load = (): Stored | null => {
    let raw: string;
    try {
      raw = readFileSync(target(), "utf-8");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return {};
      warnOnce(`The links between findings and changes cannot be read and are left as they are: ${(err as Error).message}`);
      return null;
    }
    try {
      const stored = JSON.parse(raw) as unknown;
      if (typeof stored === "object" && stored !== null && !Array.isArray(stored)) return stored as Stored;
    } catch {
      // Damaged: put aside below.
    }
    const aside = `${target()}.damaged-${Date.now()}`;
    try {
      renameSync(target(), aside);
    } catch {
      return null;
    }
    warnOnce(`The links between findings and changes were damaged and are kept as ${aside}.`);
    return {};
  };
  const save = (stored: Stored): void => {
    try {
      mkdirSync(path.dirname(target()), { recursive: true });
      writeFileSync(`${target()}.tmp`, JSON.stringify(stored));
      renameSync(`${target()}.tmp`, target());
    } catch (err) {
      console.warn(`The link between a finding and its change was not saved: ${err instanceof Error ? err.message : String(err)}`);
    }
  };
  const links: SwFindingLinks = {
    link(projectId, findingId, changeId) {
      const stored = load();
      if (!stored) return;
      stored[projectId] = { ...stored[projectId], [findingId]: changeId };
      save(stored);
    },
    of: (projectId) => load()?.[projectId] ?? {},
    reconcile(projectId, isSw, snapshot) {
      const stored = load();
      const mine = stored?.[projectId];
      if (!stored || !mine) return;
      const open = isSw ? openIds(snapshot) : new Set<string>();
      if (!open) return;
      const kept = Object.fromEntries(Object.entries(mine).filter(([finding]) => open.has(finding)));
      if (Object.keys(kept).length === Object.keys(mine).length) return;
      if (Object.keys(kept).length > 0) stored[projectId] = kept;
      else delete stored[projectId];
      save(stored);
    },
    decorate(projects, cards, reader) {
      const named = new Map<string, string>();
      for (const project of projects) {
        if (!isSwProject(project)) {
          links.reconcile(project.id, false);
          continue;
        }
        if (Object.keys(links.of(project.id)).length === 0) continue;
        links.reconcile(project.id, true, readSwSnapshot(project, reader, undefined, true));
        for (const [finding, change] of Object.entries(links.of(project.id))) named.set(`sw:${project.id}:${change}`, finding);
      }
      return cards.map((card) => (named.has(card.taskId) ? { ...card, fixNowForTriageId: named.get(card.taskId) } : card));
    },
    linkedCards(projects, reader) {
      for (const project of projects.filter((p) => !isSwProject(p))) links.reconcile(project.id, false);
      const linked = projects.filter((p) => isSwProject(p) && Object.keys(links.of(p.id)).length > 0);
      if (linked.length === 0) return [];
      return links.decorate(linked, swCardsFor(linked, reader), reader).filter((card) => "fixNowForTriageId" in card);
    },
  };
  return links;
}

export const sharedSwFindingLinks = createSwFindingLinks();
