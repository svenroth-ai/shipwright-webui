/*
 * The board's two lanes: collapsed (to one line) and hidden (via the board
 * filter), remembered in this browser (FR-01.38). One small store, so the
 * filter and the lane read the same value without a reload.
 */
import { useSyncExternalStore } from "react";

export type BoardLaneId = "pipelines" | "campaigns";

export interface BoardLanePref {
  collapsed: boolean;
  hidden: boolean;
}

export type BoardLanePrefs = Record<BoardLaneId, BoardLanePref>;

export const BOARD_LANES_KEY = "webui.boardLanes";
export const BOARD_LANE_IDS: readonly BoardLaneId[] = ["pipelines", "campaigns"];

const DEFAULTS: BoardLanePrefs = {
  pipelines: { collapsed: false, hidden: false },
  campaigns: { collapsed: false, hidden: false },
};

export function parseLanePrefs(raw: string | null): BoardLanePrefs {
  try {
    const data = JSON.parse(raw ?? "{}") as Partial<Record<BoardLaneId, Partial<BoardLanePref>>>;
    const read = (id: BoardLaneId): BoardLanePref => ({
      collapsed: data?.[id]?.collapsed === true,
      hidden: data?.[id]?.hidden === true,
    });
    return { pipelines: read("pipelines"), campaigns: read("campaigns") };
  } catch {
    return DEFAULTS;
  }
}

const listeners = new Set<() => void>();
// What was last read, so the snapshot keeps its identity while nothing changed.
let cache: { raw: string | null; prefs: BoardLanePrefs } | null = null;
// Used when storage refuses (private mode): the choice still holds for the visit.
let fallback: string | null = null;

function readRaw(): string | null {
  // A refused write is newer than whatever storage still holds.
  if (fallback !== null) return fallback;
  try {
    return localStorage.getItem(BOARD_LANES_KEY);
  } catch {
    return null;
  }
}

export function getLanePrefs(): BoardLanePrefs {
  const raw = readRaw();
  if (!cache || cache.raw !== raw) cache = { raw, prefs: parseLanePrefs(raw) };
  return cache.prefs;
}

export function setLanePref(lane: BoardLaneId, patch: Partial<BoardLanePref>): void {
  const prefs = getLanePrefs();
  const raw = JSON.stringify({ ...prefs, [lane]: { ...prefs[lane], ...patch } });
  try {
    localStorage.setItem(BOARD_LANES_KEY, raw);
    fallback = null;
  } catch {
    fallback = raw;
  }
  for (const l of listeners) l();
}

export function showAllLanes(): void {
  for (const id of BOARD_LANE_IDS) if (getLanePrefs()[id].hidden) setLanePref(id, { hidden: false });
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

export function useBoardLanePrefs(): BoardLanePrefs {
  return useSyncExternalStore(subscribe, getLanePrefs, getLanePrefs);
}
