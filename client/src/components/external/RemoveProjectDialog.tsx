/*
 * RemoveProjectDialog — asks before a project is taken out of the Web UI
 * (FR-01.38): it names the tasks the server-side cascade removes with it and
 * says that the files on disk stay. A half-height bottom sheet on a phone, a
 * centred dialog elsewhere.
 */
import { useLayoutEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Trash2, X } from "lucide-react";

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
  // Per project, so that a dialog closed during a slow delete and opened again
  // still says "Removing…" (or why it failed). The ref blocks a second send on a
  // double tap, before the state has rendered.
  const sending = useRef(new Set<string>());
  const [status, setStatus] = useState<Record<string, { pending: boolean; error?: string }>>({});
  const shown = useRef<string | null>(null);
  const shownId = project?.id ?? null;
  useLayoutEffect(() => {
    shown.current = shownId;
  }, [shownId]);

  if (!project) return null;
  const title = `Remove ${project.name}?`;

  async function confirmRemove() {
    if (!project || sending.current.has(project.id)) return;
    const id = project.id;
    sending.current.add(id);
    setStatus((all) => ({ ...all, [id]: { pending: true } }));
    try {
      await remove.mutateAsync(id);
      // Close only the dialog of this project; another one may be open by now.
      if (shown.current === id) onClose();
      setStatus((all) => ({ ...all, [id]: { pending: false } }));
    } catch (err) {
      setStatus((all) => ({ ...all, [id]: { pending: false, error: err instanceof Error ? err.message : String(err) } }));
    } finally {
      sending.current.delete(id);
    }
  }

  const { pending = false, error } = status[project.id] ?? {};
  // Closing forgets a failure; a running delete keeps its state.
  const close = () => {
    const id = project.id;
    setStatus((all) => (all[id]?.pending ? all : { ...all, [id]: { pending: false } }));
    onClose();
  };

  return (
    <FormDialog
      describedBy="project-remove-warning"
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
      testId="project-remove-dialog"
      title={title}
      subtitle=""
      ground="plain"
      fit
      className="fixed top-1/2 left-1/2 z-50 flex w-full max-w-[min(440px,var(--safe-w))] -translate-x-1/2 -translate-y-1/2 flex-col rounded-[var(--radius-card)] bg-[var(--color-surface)] shadow-[var(--shadow-card)]"
      header={
        <div className="ps-head">
          <Dialog.Title className="ps-title">{title}</Dialog.Title>
          <Dialog.Close asChild>
            <button type="button" className="ps-close" aria-label="Close" data-testid="project-remove-close">
              <X size={18} aria-hidden="true" />
            </button>
          </Dialog.Close>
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
        <div className="ps-body ps-remove-text" id="project-remove-warning">
          <p>Remove &quot;{project.name}&quot; from the WebUI?</p>
          {taskCount > 0 && (
            <p data-testid="project-remove-tasks">
              {taskCount} task{taskCount === 1 ? "" : "s"} belonging to this project will also be removed from the
              board.
            </p>
          )}
          <p className="ps-muted">Project files on disk (and Claude transcripts) are NOT deleted.</p>
          {error && (
            <p role="alert" className="ps-error" data-testid="project-remove-error">
              Remove failed: {error}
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
