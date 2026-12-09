/*
 * TriageFixNowDialog — the New Task dialog filled in from a finding. The page
 * owns it, so it survives the details closing (iterate-2026-05-21).
 */
import { useCallback, useState } from "react";

import { useProjectActions } from "../../hooks/useProjectActions";
import { NewIssueModal } from "../external/NewIssueModal";
import type { FixNowIntent } from "./fixNowIntent";

interface State {
  open: boolean;
  projectId: string | null;
  intent: FixNowIntent | null;
}

export function useFixNowDialog() {
  const [state, setState] = useState<State>({ open: false, projectId: null, intent: null });
  const actions = useProjectActions(state.projectId);
  const onFixNow = useCallback((projectId: string, intent: FixNowIntent) => setState({ open: true, projectId, intent }), []);
  const { intent } = state;

  const dialog = (
    <NewIssueModal
      open={state.open}
      onOpenChange={(open) => setState((p) => ({ ...p, open }))}
      action={intent?.action ?? null}
      projectActions={actions.data}
      initialTitle={intent?.initialTitle}
      initialDescription={intent?.initialDescription}
      initialPhaseId={intent?.initialPhaseId}
      initialPriority={intent?.initialPriority}
      initialDomain={intent?.initialDomain}
      initialProjectId={intent?.projectId}
      fixNowForTriageId={intent?.triageItemId}
    />
  );
  return { onFixNow, dialog };
}
