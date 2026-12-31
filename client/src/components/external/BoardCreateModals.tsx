/*
 * BoardCreateModals — the board's create dialogs and their state, outside the
 * page: opening one renders only this, not the board behind it.
 */
import { useImperativeHandle, useState, type ComponentProps, type Ref } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { useProjectActions } from "../../hooks/useProjectActions";
import type { ActionDefinition } from "../../lib/externalApi";
import { ContinuePipelineModal } from "./ContinuePipelineModal";
import { NewIssueModal } from "./NewIssueModal";

/** The "Continue Pipeline" entry of the create menu: its own dialog, not NewIssueModal. */
export const CONTINUE_PIPELINE_ACTION_ID = "continue-pipeline";

export interface BoardCreateModalsHandle {
  open: (action: ActionDefinition, projectId?: string) => void;
  isOpen: () => boolean;
}

type Pipeline = ComponentProps<typeof ContinuePipelineModal>;

export function BoardCreateModals({
  handle,
  projectId,
  project,
  runConfig,
}: {
  handle: Ref<BoardCreateModalsHandle>;
  /** The project the board shows. */
  projectId: string | null;
  project: Pipeline["project"];
  runConfig: Pipeline["runConfig"];
}) {
  const queryClient = useQueryClient();
  const [action, setAction] = useState<ActionDefinition | null>(null);
  const [open, setOpen] = useState(false);
  // Set only by the All-Projects cascade; null = the modal follows the active project.
  const [chosenProjectId, setChosenProjectId] = useState<string | null>(null);
  const [pipelineOpen, setPipelineOpen] = useState(false);
  // The catalog of the chosen project (cached by the cascade's own fetch), else of the active one.
  const actions = useProjectActions(chosenProjectId ?? projectId);

  useImperativeHandle(
    handle,
    () => ({
      isOpen: () => open,
      open(next, forProject) {
        if (next.id === CONTINUE_PIPELINE_ACTION_ID) {
          setPipelineOpen(true);
          return;
        }
        setChosenProjectId(forProject ?? null);
        setAction(next);
        setOpen(true);
      },
    }),
    [open],
  );

  return (
    <>
      <NewIssueModal
        open={open}
        onOpenChange={setOpen}
        action={action}
        projectActions={actions.data}
        initialProjectId={chosenProjectId ?? undefined}
        // The new Draft row appears at once, not with the next poll.
        onTaskCreated={() => void queryClient.invalidateQueries({ queryKey: ["external-tasks"] })}
      />
      <ContinuePipelineModal open={pipelineOpen} onOpenChange={setPipelineOpen} project={project} runConfig={runConfig} />
    </>
  );
}
