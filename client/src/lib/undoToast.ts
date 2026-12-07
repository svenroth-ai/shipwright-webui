/*
 * Undo toast store (FR-01.38). A move happens at once; the toast offers to take
 * it back. Rendered once by <ToastRegion/> in the shell.
 */
export interface UndoToast {
  id: number;
  message: string;
  onUndo: () => void;
  duration: number;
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
