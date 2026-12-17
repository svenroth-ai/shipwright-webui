/*
 * The words a person reads for a session state, at every width (FR-01.38, design-check C1):
 * no underscores and no machine id. The desktop shows the same words as a phone or tablet.
 */
const TOUCH_LABELS: Record<string, string> = {
  awaiting_external_start: "awaiting launch",
};

export function sessionStateLabel(state: string): string {
  return TOUCH_LABELS[state] ?? state.replace(/_/g, " ");
}

/** The same display words on session badges and the compact Board filter. */
export function sessionBadgeLabel(state: string): string {
  if (state === "active") return "In progress";
  if (state === "jsonl_missing") return "JSONL missing";
  const label = sessionStateLabel(state);
  return label.charAt(0).toUpperCase() + label.slice(1);
}
