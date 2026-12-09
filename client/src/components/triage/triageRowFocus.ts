/*
 * Where the focus goes when a Triage action form closes: its opener (a menu
 * entry or swipe button) is gone by then. Back to the finding's three dots or
 * title; when the finding has left the list, to the one after it, else before.
 * A finding is named by project and id: two projects may use the same id.
 */
export interface RowRef {
  projectId: string;
  id: string;
}

/** The selector of one project's rows. */
export const rowScope = (projectId: string) => `.triage-row[data-project="${CSS.escape(projectId)}"]`;

const find = (row: RowRef, testId: string) =>
  document.querySelector<HTMLElement>(`${rowScope(row.projectId)} [data-testid="${CSS.escape(testId)}"]`);

/** Where a menu hangs on a tablet: the row's three dots. */
export function rowAnchor(projectId: string, id: string): HTMLElement | null {
  return find({ projectId, id }, `triage-row-${id}-more`);
}

/** The findings in list order, taken when a form opens. */
export function rowOrder(): RowRef[] {
  return Array.from(document.querySelectorAll<HTMLElement>(".triage-row[data-testid]"), (el) => ({
    projectId: el.dataset.project ?? "",
    id: (el.dataset.testid ?? "").replace("triage-item-", ""),
  }));
}

/** Returns the cancel: the page may be gone before the focus moves. */
export function focusBackToRow(row: RowRef, order: readonly RowRef[]): () => void {
  // After the dialog's own focus handling.
  const timer = setTimeout(() => {
    // Something else holds the focus (the details sheet): leave it there.
    if (document.activeElement && document.activeElement !== document.body) return;
    const at = order.findIndex((r) => r.id === row.id && r.projectId === row.projectId);
    const rows = [row, ...order.slice(at + 1), ...order.slice(0, Math.max(at, 0)).reverse()];
    for (const r of rows) {
      const target = rowAnchor(r.projectId, r.id) ?? find(r, `triage-item-${r.id}-title`);
      if (target) {
        target.focus({ preventScroll: true });
        return;
      }
    }
  }, 50);
  return () => clearTimeout(timer);
}
