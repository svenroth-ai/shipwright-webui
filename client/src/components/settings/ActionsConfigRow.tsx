/*
 * Per-project Actions JSON management row — Upload / Reset / state badge.
 *
 * Extracted from ActionsConfigCard (iterate-2026-06-14-actions-config-ux) so
 * the same surface is reusable in TWO places:
 *   - Settings page (ActionsConfigCard maps every real project)
 *   - Project edit modal (ProjectSettingsDialog renders one project)
 *
 * `hideProjectHeader` drops the project name + path block (the edit modal
 * already shows both) — only the state badge + Upload/Reset controls +
 * inline banners remain.
 *
 * Validation is server-side only; the client reads the file as text and POSTs
 * it. Structured server error codes render in an inline banner (role="alert").
 */

import { Upload } from "lucide-react";
import { useState } from "react";
import type { Project } from "../../types";
import { readFileAsText } from "../../lib/readFile";
import { formatUploadError } from "../../lib/actionsUpload";
import {
  useProjectActions,
  useResetActionsJson,
  useUploadActionsJson,
} from "../../hooks/useProjectActions";
import { ResetActionsDialog } from "./ResetActionsDialog";

const MAX_UPLOAD_BYTES = 256 * 1024;

export interface ActionsConfigRowProps {
  project: Project;
  /**
   * When true, omit the project name + path header (the host already shows
   * them — e.g. the project edit modal). Badge + controls + banners stay.
   */
  hideProjectHeader?: boolean;
}

export function ActionsConfigRow({
  project,
  hideProjectHeader = false,
}: ActionsConfigRowProps) {
  const actionsQuery = useProjectActions(project.id);
  const upload = useUploadActionsJson();
  const reset = useResetActionsJson();
  const [localError, setLocalError] = useState<string | null>(null);
  const [localSuccess, setLocalSuccess] = useState<string | null>(null);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

  const fromUser = actionsQuery.data?.fromUser === true;
  const malformed = (actionsQuery.data?.diagnostics ?? []).some(
    (d) => d.code === "actions_file_malformed",
  );
  const sourceState: "custom" | "bundled" | "malformed" = malformed
    ? "malformed"
    : fromUser
      ? "custom"
      : "bundled";

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    // Reset the input so the same file can be re-selected after an error.
    e.target.value = "";
    if (!file) return;

    setLocalError(null);
    setLocalSuccess(null);

    if (file.size > MAX_UPLOAD_BYTES) {
      setLocalError(
        `File is ${file.size.toLocaleString()} bytes; the limit is ${MAX_UPLOAD_BYTES.toLocaleString()} bytes.`,
      );
      return;
    }

    let text: string;
    try {
      text = await readFileAsText(file);
    } catch (err) {
      setLocalError(`Could not read file: ${String(err).slice(0, 200)}`);
      return;
    }

    try {
      await upload.mutateAsync({ projectId: project.id, jsonContent: text });
      setLocalSuccess(`Uploaded ${file.name}`);
    } catch (err) {
      setLocalError(formatUploadError(err));
    }
  }

  // Reset is enabled when the user file is in use OR malformed — the
  // malformed case is exactly when a user wants to delete the file from
  // the UI without opening a terminal.
  const canReset = fromUser || malformed;

  function handleReset() {
    if (!canReset) return;
    setConfirmResetOpen(true);
  }

  async function handleResetConfirmed() {
    setConfirmResetOpen(false);
    setLocalError(null);
    setLocalSuccess(null);
    try {
      await reset.mutateAsync({ projectId: project.id });
      setLocalSuccess("Reset to bundled default");
    } catch (err) {
      setLocalError(formatUploadError(err));
    }
  }

  return (
    <div data-testid={`actions-config-row-${project.id}`} className="actions-row">
      <div className="actions-line">
        <div className="actions-id" data-settings-help={hideProjectHeader ? undefined : `actions-config-reset-${project.id}`}>
          {hideProjectHeader ? null : <span className="actions-name">{project.name}</span>}
          <StateBadge testId={`actions-config-state-${project.id}`} state={sourceState} />
          {hideProjectHeader ? null : <span className="actions-path" title={project.path}>{project.path}</span>}
        </div>

        <div className="actions-btns">
          <label
            // pointer-coarse:min-h-[44px] and the matching button rule live in settings-actions.css (touch-target floor).
            className="actions-btn relative focus-within:ring-2 focus-within:ring-[var(--color-primary)]"
            style={{ cursor: upload.isPending ? "not-allowed" : "pointer", opacity: upload.isPending ? 0.6 : 1 }}
          >
            <Upload size={14} aria-hidden className="settings-upload-icon" />
            {upload.isPending ? "Uploading…" : "Upload .json"}
            <input
              type="file"
              accept="application/json,.json"
              onChange={handleFile}
              data-testid={`actions-config-file-${project.id}`}
              disabled={upload.isPending}
              // visually hidden, not display:none: the keyboard must reach it
              className="sr-only"
            />
          </label>

          <button
            type="button"
            onClick={handleReset}
            data-testid={`actions-config-reset-${project.id}`}
            disabled={!canReset || reset.isPending}
            className="actions-btn"
            title={canReset ? "Remove .shipwright-webui/actions.json" : "Already on bundled default"}
          >
            {reset.isPending ? "Resetting…" : "Reset to default"}
          </button>
        </div>
      </div>

      {localError && (
        <div
          data-testid={`actions-config-error-${project.id}`}
          role="alert"
          style={{
            marginTop: "8px",
            padding: "8px 10px",
            background: "var(--color-error-bg)",
            border: "1px solid var(--color-error)",
            color: "var(--color-error)",
            borderRadius: "var(--radius-button)",
            fontSize: "12px",
          }}
        >
          {localError}
        </div>
      )}
      {!localError && localSuccess && (
        <div
          data-testid={`actions-config-success-${project.id}`}
          role="status"
          style={{
            marginTop: "8px",
            padding: "8px 10px",
            background: "var(--color-success-bg, #e6f6ec)",
            border: "1px solid var(--color-success, #2f9e44)",
            color: "var(--color-success, #2f9e44)",
            borderRadius: "var(--radius-button)",
            fontSize: "12px",
          }}
        >
          {localSuccess}
        </div>
      )}

      <ResetActionsDialog
        open={confirmResetOpen}
        onOpenChange={setConfirmResetOpen}
        projectName={project.name}
        onConfirm={handleResetConfirmed}
        testIdSuffix={project.id}
      />
    </div>
  );
}

function StateBadge({
  state,
  testId,
}: {
  state: "custom" | "bundled" | "malformed";
  testId: string;
}) {
  // Colours per state live in settings-actions.css (Custom blue, Malformed red, Bundled grey).
  const label = { custom: "Custom", bundled: "Bundled", malformed: "Malformed" }[state];
  return (
    <span data-testid={testId} className="actions-state" data-state={state}>
      {label}
    </span>
  );
}
