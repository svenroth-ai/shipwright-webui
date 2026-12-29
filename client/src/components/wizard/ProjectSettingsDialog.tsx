/*
 * Iterate 3.7e-b3 (2026-04-22) — Project Settings dialog. A bottom sheet on a
 * phone, a centred dialog elsewhere (FR-01.38, FormDialog); styles in
 * styles/project-dialogs.css.
 *
 * Opens from the gear icon in the Projects table row. Lets the user
 * rename the project and pick a color. Path is displayed read-only
 * (changing the project path is destructive — Shipwright plugin chain
 * reads this from shipwright_run_config.json and changing it would
 * orphan an existing JSONL in ~/.claude/projects; user can unregister
 * + re-register via the wizard).
 *
 * Submit = PATCH /api/projects/:id { name, shared, settings: { color, shipwrightVersion? } }.
 * Server deep-merges settings (see project-manager.ts update()).
 *
 * On error: inline red banner with role="alert"; dialog stays open
 * so the user can edit + retry.
 *
 * Testids:
 *   project-settings-dialog     — root
 *   project-settings-name       — name input
 *   project-settings-path       — path (read-only) display
 *   project-settings-color-<v>  — swatches (delegated to ProjectColorPicker)
 *   project-settings-version*   — Shipwright 1.0 / 2.0 choice (ShipwrightVersionField)
 *   project-settings-save       — submit button
 *   project-settings-cancel     — cancel button
 *   project-settings-error      — inline error banner (role="alert")
 */
import { useEffect, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { apiFetch, apiPost } from '../../lib/api';
import { useUpdateProject } from '../../hooks/useUpdateProject';
import { ProjectColorPicker } from './ProjectColorPicker';
import { ShipwrightVersionField } from './ShipwrightVersionField';
import { ActionsConfigRow } from '../settings/ActionsConfigRow';
import { FormDialog } from '../common/FormDialog';
import '../../styles/project-dialogs.css';
import type { Project, ShipwrightVersion } from '../../types';

interface ProjectSettingsDialogProps {
  project: Project | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function ProjectSettingsDialog({
  project,
  open,
  onOpenChange,
}: ProjectSettingsDialogProps) {
  const [name, setName] = useState('');
  const [color, setColor] = useState<string | null>(null);
  const [shared, setShared] = useState(false);
  const [version, setVersion] = useState<ShipwrightVersion>('1.0');
  const [moveMsg, setMoveMsg] = useState<string | null>(null);
  const dataStatus = useQuery({
    queryKey: ['project-data-status', project?.id],
    queryFn: () =>
      apiFetch<{ legacyPresent: boolean; swEntryPresent?: boolean }>(`/projects/${project?.id}/data-status`),
    enabled: open && !!project && !project.synthesized,
    // The folder can gain sw.py while the app is open: check again on every open.
    staleTime: 0,
  });
  const migrate = useMutation({
    mutationFn: () => apiPost<{ moved: string[]; conflicts: string[] }>(`/projects/${project?.id}/migrate-data`, {}),
    onSuccess: (r) => {
      setMoveMsg(`Moved ${r.moved.length} file(s)${r.conflicts.length ? `, ${r.conflicts.length} skipped (already in your user folder)` : ''}.`);
      dataStatus.refetch();
    },
  });
  const updateProject = useUpdateProject();

  // Re-seed local state every time the dialog is opened with a new project.
  useEffect(() => {
    if (open && project) {
      setName(project.name);
      setColor(project.settings?.color ?? null);
      setShared(project.shared === true);
      setVersion(project.settings?.shipwrightVersion ?? '1.0');
      setMoveMsg(null);
      updateProject.reset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, project?.id]);

  if (!project) return null;

  const canSubmit = name.trim().length > 0 && !updateProject.isPending;

  async function handleSave() {
    if (!project || !canSubmit) return;
    try {
      await updateProject.mutateAsync({
        id: project.id,
        patch: {
          name: name.trim(),
          shared,
          // The server merges settings, so only the keys sent here change.
          // The version is sent only when changed, so a 1.0 project's record stays as it was.
          settings: {
            color: color ?? undefined,
            ...(version !== (project.settings?.shipwrightVersion ?? '1.0') && { shipwrightVersion: version }),
          },
        },
      });
      onOpenChange(false);
    } catch {
      // Error surfaced via updateProject.error — banner is already
      // rendered. Keep the dialog open so the user can edit + retry.
    }
  }

  const errorMessage =
    updateProject.error instanceof Error
      ? updateProject.error.message
      : updateProject.error
        ? String(updateProject.error)
        : null;

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      testId="project-settings-dialog"
      title="Project Settings"
      subtitle=""
      ground="plain"
      className="fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 bg-[var(--color-surface)] rounded-[var(--radius-card)] shadow-[var(--shadow-card)] w-full max-w-[min(520px,var(--safe-w))] max-h-[90vh] overflow-hidden flex flex-col z-50"
      header={
        <div className="ps-head">
          <Dialog.Title className="ps-title">Project Settings</Dialog.Title>
          <Dialog.Description className="sr-only">Edit project name, color and Shipwright version</Dialog.Description>
          <Dialog.Close asChild>
            <button type="button" className="ps-close" aria-label="Close">
              <X size={18} />
            </button>
          </Dialog.Close>
        </div>
      }
    >
      <form
        className="ps-form"
        onSubmit={(e) => {
          e.preventDefault();
          void handleSave();
        }}
      >
        <div className="ps-body">
          {/* Error banner (inline, role=alert) */}
          {errorMessage && (
            <div data-testid="project-settings-error" role="alert" className="ps-error">
              <strong>Save failed:</strong> {errorMessage}
            </div>
          )}

          <label className="ps-field">
            <span className="ps-label">Project Name</span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              data-testid="project-settings-name"
              placeholder="My Awesome App"
              className="ps-input"
            />
          </label>

          {/* Path (read-only) */}
          <div className="ps-field">
            <span className="ps-label">Project Directory</span>
            <div data-testid="project-settings-path" className="ps-input ps-path" title={project.path}>
              <span>{project.path}</span>
            </div>
            <p className="ps-hint">Path cannot be changed. Unregister and re-add the project to move it.</p>
          </div>

          {/* Color picker */}
          <ProjectColorPicker value={color} onChange={setColor} testidPrefix="project-settings-color" />

          {!project.synthesized && (
            <ShipwrightVersionField value={version} onChange={setVersion} swEntryPresent={dataStatus.data?.swEntryPresent} />
          )}

          {/* Where the webui keeps its own files (iterate-2026-10-30-central-data-default). */}
          {!project.synthesized && (
            <div data-testid="project-settings-shared">
              <label className="ps-shared sw-switch-row">
                <input
                  type="checkbox"
                  checked={shared}
                  onChange={(e) => setShared(e.target.checked)}
                  className="sw-switch accent-[var(--color-primary)]"
                />
                <span>
                  <span className="ps-label">Keep Web UI data in the repo (actions.json, screenshots &hellip;)</span>
                  <span className="ps-hint">
                    Off: files live in your user folder (~/.shipwright-webui). Switching does not move
                    existing files.
                  </span>
                </span>
              </label>
              {dataStatus.data?.legacyPresent && !shared && (
                <button
                  type="button"
                  data-testid="project-settings-migrate"
                  title="Copies the files to your user folder, then removes them from the repository (a tracked file shows up as deleted in git)."
                  disabled={migrate.isPending}
                  onClick={() => migrate.mutate()}
                  className="ps-migrate"
                >
                  Move to user folder
                </button>
              )}
              {moveMsg && <p className="ps-hint">{moveMsg}</p>}
            </div>
          )}

          {/* Actions configuration (iterate-2026-06-14-actions-config-ux) —
              same upload/reset surface as the Settings page, scoped to this
              project. `hideProjectHeader` drops the redundant name/path (the
              dialog already shows both). Gated to match ActionsConfigCard's
              filter (real, non-synthesized project). */}
          {!project.synthesized && project.path && (
            <div data-testid="project-settings-actions" className="ps-field">
              <span className="ps-label">Actions configuration</span>
              <p className="ps-hint">
                Replace this project&rsquo;s <span className="font-mono">.shipwright-webui/actions.json</span> to
                customize the <span className="font-mono">+ New ▾</span> dropdown. Validated against the schema
                before it overwrites on disk.
              </p>
              <ActionsConfigRow project={project} hideProjectHeader />
            </div>
          )}
        </div>

        <div className="ps-foot">
          <button type="button" onClick={() => onOpenChange(false)} data-testid="project-settings-cancel" className="btn-outline">
            Cancel
          </button>
          <button type="submit" disabled={!canSubmit} data-testid="project-settings-save" className="btn-primary">
            {updateProject.isPending ? 'Saving...' : 'Save'}
          </button>
        </div>
      </form>
    </FormDialog>
  );
}
