/*
 * headerMenuModel — the ONE set of task-header actions, shown as a dropdown
 * (HeaderMenuItems, the desktop's order, dividers, tones and icons) and as a
 * bottom sheet in the phone layout (HeaderMenuSheet, the prototype's).
 * Test ids are load-bearing: Playwright specs target every one of them.
 */
import {
  ArrowLeft, Check, ChevronUp, Clipboard, Folder, Info, Pencil, RefreshCw, SlidersHorizontal, Square,
  SquarePen, Terminal, Trash2, Undo2, X, type LucideIcon,
} from "lucide-react";

import type { ExternalTask } from "../../../lib/externalApi";
import { isReadOnlyTask, swReopenable, swStoppable } from "../../../lib/swBoard";
import { isInProgressState } from "../../../lib/taskLifecycle";

export interface HeaderMenuItemsProps {
  task: ExternalTask;
  showDebug: boolean;
  /** The task is shown as a chat: the stop entry names the chat session (FR-01.86, E-24). */
  chat?: boolean;
  /** "Stop run" is being sent. */
  stopping?: boolean;
  onRename: () => void;
  onEditTask: () => void;
  onCopyUuid: () => void;
  onCopyResumeCommand: () => void;
  onOpenProjectPicker: () => void;
  onMoveToBacklog: () => void;
  onReopen: () => void;
  onClose: () => void;
  onStopTerminal: () => void;
  onDeleteClick: () => void;
  onOpenClearHistory: () => void;
  onToggleDebug: () => void;
}

export interface HeaderMenuEntry {
  id: string;
  label: string;
  icon: LucideIcon;
  run: () => void;
  /**
   * When the dropdown may call `run`: "now", on the next frame (the menu's focus
   * trap must be gone first) or after the project popover's fresh tick.
   */
  when?: "frame" | "delayed";
  /** A copy: the sheet runs it inside the tap, which a clipboard write needs. */
  copies?: boolean;
  danger?: boolean;
  muted?: boolean;
  disabled?: boolean;
  keepOpen?: boolean;
  separatorBefore?: boolean;
}

export function headerMenuEntries(p: HeaderMenuItemsProps): HeaderMenuEntry[] {
  // A Shipwright 2.0 change has no session and no stored task: its run can be stopped, a delivered one re-opened.
  if (isReadOnlyTask(p.task)) {
    const label = p.stopping ? "Stopping…" : "Stop run after this step";
    return [
      ...(swStoppable(p.task) ? [{ id: "stop-terminal", label, icon: X, run: p.onStopTerminal, disabled: p.stopping }] : []),
      ...(swReopenable(p.task) ? [{ id: "reopen", label: "Re-open", icon: Undo2, run: p.onReopen, when: "frame" as const }] : []),
    ];
  }
  const done = p.task.state === "done";
  const running = isInProgressState(p.task.state);
  const entries: (HeaderMenuEntry | false)[] = [
    { id: "rename", label: "Rename", icon: Pencil, run: p.onRename },
    { id: "edit-task", label: "Edit task", icon: SquarePen, run: p.onEditTask },
    { id: "copy-uuid", label: "Copy session UUID", icon: Clipboard, run: p.onCopyUuid, when: "frame", copies: true },
    p.task.state !== "draft" && !p.chat && { // a chat has no resume command: writing a message resumes the session
      id: "copy-resume-command", label: "Copy Resume command", icon: Clipboard, run: p.onCopyResumeCommand, when: "frame", copies: true,
    },
    { id: "move-project", label: "Move to project…", icon: Folder, run: p.onOpenProjectPicker, when: "delayed" },
    running && { id: "backlog", label: "Move to Backlog", icon: Undo2, run: p.onMoveToBacklog, separatorBefore: true },
    // done → draft (session preserved, so the header CTA becomes Resume).
    done && { id: "reopen", label: "Re-open", icon: Undo2, run: p.onReopen, separatorBefore: true },
    { id: "close", label: "Close task", icon: X, run: p.onClose, disabled: done, separatorBefore: !running && !done },
    { id: "stop-terminal", label: p.chat ? "Stop chat session" : "Stop terminal session", icon: X, run: p.onStopTerminal },
    { id: "delete", label: "Delete task", icon: Trash2, run: p.onDeleteClick, danger: true },
    { id: "clear-history", label: "Clear terminal history", icon: Trash2, run: p.onOpenClearHistory, when: "frame", danger: true },
    {
      id: "toggle-debug", label: p.showDebug ? "Hide session details" : "Show session details", icon: ChevronUp,
      run: p.onToggleDebug, keepOpen: true, muted: true, separatorBefore: true,
    },
  ];
  return entries.filter((e): e is HeaderMenuEntry => e !== false);
}

/** The prototype's sheet: its icons, one divider, Delete last and alone in red. */
const SHEET_ICONS: Record<string, LucideIcon> = {
  "edit-task": SlidersHorizontal,
  "copy-resume-command": Terminal,
  backlog: ArrowLeft,
  close: Check,
  "stop-terminal": Square,
  "clear-history": RefreshCw,
  "toggle-debug": Info,
};
const SHEET_LAST = ["clear-history", "toggle-debug", "delete"];

export function headerSheetEntries(p: HeaderMenuItemsProps): HeaderMenuEntry[] {
  const all = headerMenuEntries(p).map((e) => ({
    ...e,
    icon: SHEET_ICONS[e.id] ?? e.icon,
    danger: e.id === "delete",
    muted: false,
    separatorBefore: e.id === "delete",
  }));
  const first = all.filter((e) => !SHEET_LAST.includes(e.id));
  return [...first, ...SHEET_LAST.flatMap((id) => all.filter((e) => e.id === id))];
}
