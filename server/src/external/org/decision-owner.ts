import { readLeadwrightState } from "../../core/leadwright-state-reader.js";

export type DecisionOwnerFailure = { status: "lead_unknown" } | { status: "decision_owner_registry_unavailable" };

/** Call while holding the decisions lock. Archived assistants still own their proposals. */
export function decisionOwnerFailure(leadsRoot: string, leadId: string): DecisionOwnerFailure | null {
  const registry = readLeadwrightState(leadsRoot);
  if (!registry.ok) return { status: "decision_owner_registry_unavailable" };
  return Object.hasOwn(registry.state.assistants ?? {}, leadId) ? null : { status: "lead_unknown" };
}
