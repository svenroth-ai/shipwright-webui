/*
 * headerMenuModel — the ONE list of task-header actions, rendered as a dropdown
 * (HeaderMenuItems) and as a bottom sheet on a phone (HeaderMenuSheet).
 * Test ids are load-bearing: Playwright specs target every one of them.
 */
import { ChevronUp, Clipboard, Folder, Pencil, SquarePen, Trash2, Undo2, X, type LucideIcon } from "lucide-react";

import type { ExternalTask } from "../../../lib/externalApi";
import { isInProgressState } from "../../../lib/taskLifecycle";

export interface HeaderMenuItemsProps {
  task: ExternalTask;
  showDebug: boolean;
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
  const done = p.task.state === "done";
  const entries: (HeaderMenuEntry | false)[] = [
    { id: "rename", label: "Rename", icon: Pencil, run: p.onRename },
    { id: "edit-task", label: "Edit task", icon: SquarePen, run: p.onEditTask },
    { id: "copy-uuid", label: "Copy session UUID", icon: Clipboard, run: p.onCopyUuid, when: "frame", copies: true },
    p.task.state !== "draft" && {
      id: "copy-resume-command", label: "Copy Resume command", icon: Clipboard, run: p.onCopyResumeCommand, when: "frame", copies: true,
    },
    { id: "move-project", label: "Move to project…", icon: Folder, run: p.onOpenProjectPicker, when: "delayed" },
    isInProgressState(p.task.state) && { id: "backlog", label: "Move to Backlog", icon: Undo2, run: p.onMoveToBacklog },
    // done → draft (session preserved, so the header CTA becomes Resume).
    done && { id: "reopen", label: "Re-open", icon: Undo2, run: p.onReopen },
    { id: "close", label: "Close task", icon: X, run: p.onClose, disabled: done },
    { id: "stop-terminal", label: "Stop terminal session", icon: X, run: p.onStopTerminal },
    { id: "delete", label: "Delete task", icon: Trash2, run: p.onDeleteClick, danger: true },
    { id: "clear-history", label: "Clear terminal history", icon: Trash2, run: p.onOpenClearHistory, when: "frame", danger: true },
    {
      id: "toggle-debug", label: p.showDebug ? "Hide session details" : "Show session details", icon: ChevronUp,
      run: p.onToggleDebug, keepOpen: true, muted: true, separatorBefore: true,
    },
  ];
  const list = entries.filter((e): e is HeaderMenuEntry => e !== false);
  // The block after "Move to project" is separated once, whatever its first entry is.
  const move = list.findIndex((e) => e.id === "move-project");
  list[move + 1].separatorBefore = true;
  return list;
}
