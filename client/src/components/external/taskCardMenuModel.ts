/* Shared by the card's dropdown menu and its phone action sheet. */
import type { ReactNode } from "react";

import type { BoardColumn } from "../../lib/boardColumnApi";

/** The menu of a Shipwright 2.0 change; an entry without a handler is not offered now. */
export interface SwCardMenuEntries {
  onOpen: () => void;
  onResume?: () => void;
  onStop?: () => void;
  /** "Re-open": a delivered change. */
  onReopen?: () => void;
  /** Being sent now: its entry says so and cannot be chosen again. */
  pending?: "resume" | "stop";
}

export interface TaskCardMenuProps {
  /** A 2.0 change card: these entries replace all of the 1.0 ones. */
  sw?: SwCardMenuEntries;
  taskId: string;
  /** Heads the phone's action sheet. */
  title?: string;
  canMoveToBacklog: boolean;
  isDone: boolean;
  onEdit: () => void;
  onBacklog: () => void;
  onReopen: () => void;
  onClose: () => void;
  onDelete: () => void;
  /** iterate-2026-06-17 — keyboard/touch/SR-accessible column move (the
   *  non-drag a11y path for DnD). Omitted ⇒ the "Move to…" submenu is hidden. */
  currentColumn?: BoardColumn;
  onMoveColumn?: (column: BoardColumn) => void;
  /** GitHub #660 — the "Task state…" submenu (own hooks, so this menu stays hook-free).
   *  On a phone it renders inside the action sheet and needs that dialog around it. */
  stateSubmenu?: ReactNode;
}

export const MOVE_COLUMNS: readonly { col: BoardColumn; label: string }[] = [
  { col: "backlog", label: "Backlog" },
  { col: "in_progress", label: "In Progress" },
  { col: "done", label: "Done" },
];
