import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ApiError } from "../../../lib/externalApi";
import type { AssistantPageView } from "../../../lib/assistantApi";
import { assistantKeys } from "../../../lib/assistantApi";
import {
  saveSharedSkills,
  sharedSkillKey,
  type SharedSkillSnapshot,
  type SharedSkillRef,
} from "../../../lib/sharedSkillApi";
import { FormDialog } from "../../common/FormDialog";
import { SharedSkillPicker } from "./SharedSkillPicker";
import { EditButton } from "./assistantBits";

function SharedSkillsEditor({
  view,
  snapshot,
  close,
}: {
  view: AssistantPageView;
  snapshot: SharedSkillSnapshot;
  close: () => void;
}) {
  const [selected, setSelected] = useState<SharedSkillRef[]>(() =>
    snapshot.assigned.map(({ name, sha256 }) => ({ name, sha256 })),
  );
  const cache = useQueryClient();
  const save = useMutation({
    mutationFn: () => saveSharedSkills(view.id, snapshot.rev!, selected),
    retry: false,
    onSuccess: () => {
      void cache.invalidateQueries({ queryKey: sharedSkillKey(view.id) });
      void cache.invalidateQueries({ queryKey: assistantKeys.page(view.id) });
      close();
    },
  });
  const stale = save.error instanceof ApiError && save.error.status === 412;
  return (
    <FormDialog
      open
      ground="leadwright"
      title="Shared skills"
      subtitle="Choose additional read-only references for this assistant."
      testId="shared-skills-editor"
      onOpenChange={(open) => {
        if (!open && !save.isPending) close();
      }}
      className="lw-task-form fixed left-1/2 top-1/2 z-50 flex max-h-[90dvh] w-[min(40rem,calc(100%-2rem))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl shadow-xl"
      sheetClassName="lw-task-form"
    >
      <div className="org-form p-4 overflow-y-auto min-h-0">
        <SharedSkillPicker
          snapshot={snapshot}
          selected={selected}
          onChange={setSelected}
          ownSkill={view.skill}
          busy={save.isPending}
        />
        {save.isError && (
          <p role="alert" className="aw-error">
            {stale
              ? "The assistant changed. Your edits are kept. Close and reopen to review the latest references."
              : "Could not save these references. Check whether the skill source is still available and try again."}
          </p>
        )}
        <div className="org-actions">
          <button type="button" className="btn-outline" disabled={save.isPending} onClick={close}>
            Cancel
          </button>
          <button
            type="button"
            className="btn-primary"
            disabled={
              save.isPending ||
              stale ||
              snapshot.rev === undefined ||
              selected.some((row) => row.name === view.skill)
            }
            onClick={() => save.mutate()}
          >
            {save.isPending ? "Saving…" : "Save shared skills"}
          </button>
        </div>
      </div>
    </FormDialog>
  );
}
export function AssistantSharedSkills({
  view,
  snapshot,
}: {
  view: AssistantPageView;
  snapshot: SharedSkillSnapshot;
}) {
  const [editing, setEditing] = useState<SharedSkillSnapshot>();
  return (
    <>
      <div className="org-row">
        <div className="org-row-main">
          <strong>Shared skills</strong>
          {snapshot.assigned.length === 0 ? (
            <p className="org-muted">None selected</p>
          ) : (
            <ul className="list-none p-0 m-0">
              {snapshot.assigned.map((row) => (
                <li key={row.name}>
                  {row.name}
                  {row.status !== "current" && (
                    <span className="org-muted">
                      {" "}
                      ·{" "}
                      {row.status === "changed"
                        ? "Source changed"
                        : row.status === "missing"
                          ? "Source missing"
                          : "Unavailable"}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
        {snapshot.rev !== undefined && (
          <EditButton
            ariaLabel="Edit shared skills"
            testId="assistant-shared-skills-edit"
            onClick={() => setEditing(snapshot)}
          />
        )}
      </div>
      {editing && <SharedSkillsEditor view={view} snapshot={editing} close={() => setEditing(undefined)} />}
    </>
  );
}
