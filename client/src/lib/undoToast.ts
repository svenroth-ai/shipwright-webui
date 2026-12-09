/*
 * Undo toast store (FR-01.38). A move happens at once; the toast offers to take
 * it back. A notice is the same toast without Undo (it may carry one action button of its own). Rendered once by
 * <ToastRegion/> in the shell.
 */
export interface UndoToast {
  id: number;
  message: string;
  /** Absent on a notice: there is nothing to take back. */
  onUndo?: () => void;
  /** A notice may carry one button of its own (e.g. "Reload"); it is not an undo. */
  action?: ToastAction;
  duration: number;
}

export interface ToastAction {
  label: string;
  run: () => void;
}

export const UNDO_TOAST_MS = 6000;
const MAX_TOASTS = 3;

let toasts: readonly UndoToast[] = [];
let nextId = 1;
const listeners = new Set<() => void>();

function publish(next: readonly UndoToast[]): void {
  toasts = next;
  for (const l of listeners) l();
}

export function showUndoToast(options: { message: string; onUndo: () => void; duration?: number }): number {
  return add(options);
}

export function showNotice(message: string, options: { action?: ToastAction; duration?: number } = {}): number {
  return add({ message, ...options });
}

function add(options: { message: string; onUndo?: () => void; action?: ToastAction; duration?: number }): number {
  const id = nextId++;
  publish([...toasts, { ...options, id, duration: options.duration ?? UNDO_TOAST_MS }].slice(-MAX_TOASTS));
  return id;
}

export function dismissToast(id: number): void {
  publish(toasts.filter((t) => t.id !== id));
}

export function getToasts(): readonly UndoToast[] {
  return toasts;
}

export function subscribeToasts(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
