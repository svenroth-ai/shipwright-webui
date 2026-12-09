/*
 * Where the focus goes when a Triage action form closes: its opener (a menu
 * entry or swipe button) is gone by then. Back to the finding's three dots or
 * title; when the finding has left the list, to the one after it, else before.
 */
const find = (testId: string) => document.querySelector<HTMLElement>(`[data-testid="${CSS.escape(testId)}"]`);

/** The finding ids in list order, taken when a form opens. */
export function rowOrder(): string[] {
  return Array.from(document.querySelectorAll<HTMLElement>(".triage-row[data-testid]"), (el) =>
    (el.dataset.testid ?? "").replace("triage-item-", ""),
  );
}

/** Returns the cancel: the page may be gone before the focus moves. */
export function focusBackToRow(itemId: string, order: readonly string[]): () => void {
  // After the dialog's own focus handling.
  const timer = setTimeout(() => {
    // Something else holds the focus (the details sheet): leave it there.
    if (document.activeElement && document.activeElement !== document.body) return;
    const at = order.indexOf(itemId);
    const ids = [itemId, ...order.slice(at + 1), ...order.slice(0, Math.max(at, 0)).reverse()];
    for (const id of ids) {
      const target = find(`triage-row-${id}-more`) ?? find(`triage-item-${id}-title`);
      if (target) {
        target.focus({ preventScroll: true });
        return;
      }
    }
  }, 50);
  return () => clearTimeout(timer);
}
