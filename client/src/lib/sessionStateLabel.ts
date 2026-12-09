/*
 * The words a person reads for a session state on a phone or tablet (FR-01.38):
 * no underscores and no machine id. The desktop keeps the raw state word.
 */
const TOUCH_LABELS: Record<string, string> = {
  awaiting_external_start: "awaiting launch",
};

export function sessionStateLabel(state: string, touch: boolean): string {
  if (!touch) return state;
  return TOUCH_LABELS[state] ?? state.replace(/_/g, " ");
}
