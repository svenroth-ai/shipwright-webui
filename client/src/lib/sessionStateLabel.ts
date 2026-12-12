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

/** The same display words on session badges and the compact Board filter. */
export function sessionBadgeLabel(state: string): string {
  if (state === "active") return "In progress";
  if (state === "jsonl_missing") return "JSONL missing";
  const label = sessionStateLabel(state, true);
  return label.charAt(0).toUpperCase() + label.slice(1);
}
