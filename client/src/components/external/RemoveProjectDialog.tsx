/*
 * RemoveProjectDialog — asks before a project is taken out of the Web UI
 * (FR-01.38): it names the tasks the server-side cascade removes with it and
 * says that the files on disk stay. A half-height bottom sheet on a phone, a
 * centred dialog elsewhere.
 */
import { useRef } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Trash2 } from "lucide-react";

import { useDeleteProject } from "../../hooks/useDeleteProject";
import { FormDialog } from "../common/FormDialog";
import "../../styles/project-dialogs.css";

export function RemoveProjectDialog({
  project,
  taskCount,
  onClose,
}: {
  /** The project to remove; null = closed. */
  project: { id: string; name: string } | null;
  taskCount: number;
  onClose: () => void;
}) {
  const remove = useDeleteProject();
  // The projects whose delete is on its way: one send each, also on a fast
  // double tap or after closing and reopening the dialog during a slow request.
  const sending = useRef(new Set<string>());
  const shown = useRef<string | null>(null);
  shown.current = project?.id ?? null;

  if (!project) return null;
  const title = `Remove ${project.name}?`;

  const close = () => {
    remove.reset();
    onClose();
  };

  async function confirmRemove() {
    if (!project || sending.current.has(project.id)) return;
    const id = project.id;
    sending.current.add(id);
    try {
      await remove.mutateAsync(id);
      // Close only the dialog of this project; another one may be open by now.
      if (shown.current === id) close();
    } catch {
      // shown in the dialog through remove.error
    } finally {
      sending.current.delete(id);
    }
  }

  const failed = remove.isError && remove.variables === project.id;
  const pending = remove.isPending && remove.variables === project.id;

  return (
    <FormDialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
      testId="project-remove-dialog"
      title={title}
      subtitle=""
      ground="plain"
      detent="half"
      className="fixed top-1/2 left-1/2 z-50 flex w-full max-w-[min(440px,var(--safe-w))] -translate-x-1/2 -translate-y-1/2 flex-col rounded-[var(--radius-card)] bg-[var(--color-surface)] shadow-[var(--shadow-card)]"
      header={
        <div className="ps-head">
          <Dialog.Title className="ps-title">{title}</Dialog.Title>
        </div>
      }
    >
      <form
        className="ps-form"
        onSubmit={(e) => {
          e.preventDefault();
          void confirmRemove();
        }}
      >
        <div className="ps-body ps-remove-text">
          <p>Remove &quot;{project.name}&quot; from the WebUI?</p>
          {taskCount > 0 && (
            <p data-testid="project-remove-tasks">
              {taskCount} task{taskCount === 1 ? "" : "s"} belonging to this project will also be removed from the
              board.
            </p>
          )}
          <p>Project files on disk (and Claude transcripts) are NOT deleted.</p>
          {failed && (
            <p role="alert" className="ps-error" data-testid="project-remove-error">
              Remove failed: {remove.error instanceof Error ? remove.error.message : String(remove.error)}
            </p>
          )}
        </div>
        <div className="ps-foot">
          <button type="button" className="btn-outline" onClick={close} data-testid="project-remove-cancel">
            Cancel
          </button>
          <button
            type="submit"
            className="btn-outline ps-danger"
            disabled={pending}
            data-testid="project-remove-confirm"
          >
            <Trash2 size={16} aria-hidden="true" /> {pending ? "Removing…" : "Remove project"}
          </button>
        </div>
      </form>
    </FormDialog>
  );
}
