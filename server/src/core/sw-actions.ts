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
  /** true: the built-in "New campaign", never an action of the project's own file that has the same id. */
  campaign?: boolean;
};

/** "New campaign": a session that plans a campaign with the operator. It exists for 2.0 projects only. */
export const CAMPAIGN_ACTION_ID = "new-campaign";

/**
 * The action's own instruction: a pointer to the guide of the project (how a campaign is planned stands
 * there and is not repeated), then the operator's words. Built at launch; a task stores only those words.
 * No double quote, backtick or $ in it: Windows PowerShell 5.1 splits a prompt at double quotes.
 */
export const CAMPAIGN_POINTER =
  "Plan a campaign for the operator as the section Plan a campaign for the operator in .shipwright/core.md says. What the operator wants:";

export function campaignPrompt(title: string, description: string | undefined): string {
  return [CAMPAIGN_POINTER, title.trim(), description?.trim()].filter(Boolean).join("\n\n");
}

const CAMPAIGN_ACTION: OfferedAction = {
  campaign: true,
  id: CAMPAIGN_ACTION_ID,
  label: "New campaign",
  kind: "external_launch",
  description: "Several changes, planned with you first.",
  command_template: "{cd.prefix}claude --session-id {task.uuid} --name {task.session_name} {plugin.dirs} {task.initial_prompt}",
  modal_fields: ["title", "description"],
};

export function swActions(actions: ActionDefinition[]): OfferedAction[] {
  return actions.filter((a) => a.id !== CAMPAIGN_ACTION_ID).flatMap((a): OfferedAction[] => {
    if (a.id === "new-iterate") return [a.label === "New iterate" ? { ...a, label: "New change" } : a, CAMPAIGN_ACTION];
    if (a.id === "new-task") return [{ ...a, offered: false }];
    if (a.id === "new-pipeline") return [{ ...a, disabled: true }];
    return [a];
  });
}
