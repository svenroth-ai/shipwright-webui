/**
 * What the create menu of a Shipwright 2.0 project offers (FR-01.01).
 * The actions stay in the list, so tasks created earlier keep their definition.
 */
import type { ActionDefinition } from "./project-actions-loader.js";

export type OfferedAction = ActionDefinition & {
  /** false: not offered in the create menu. */
  offered?: boolean;
  /** true: shown, but cannot be chosen. */
  disabled?: boolean;
};

export function swActions(actions: ActionDefinition[]): OfferedAction[] {
  return actions.map((a) => {
    if (a.id === "new-iterate" && a.label === "New iterate") return { ...a, label: "New change" };
    if (a.id === "new-task") return { ...a, offered: false };
    if (a.id === "new-pipeline") return { ...a, disabled: true };
    return a;
  });
}
