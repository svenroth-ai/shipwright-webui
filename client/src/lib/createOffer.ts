/** Which actions a create menu offers; the server marks them for Shipwright 2.0 projects (FR-01.01). */
import type { ActionDefinition } from "./externalApi";

declare module "./externalApi" {
  interface ActionDefinition {
    /** false: not offered in the create menu. */
    offered?: boolean;
    /** true: shown, but cannot be chosen. */
    disabled?: boolean;
  }
}

/** Offered actions, those that can be chosen first: the first one is the primary button. */
export function offeredActions(actions: ActionDefinition[]): ActionDefinition[] {
  const offered = actions.filter((a) => a.offered !== false);
  return [...offered.filter((a) => !a.disabled), ...offered.filter((a) => a.disabled)];
}
