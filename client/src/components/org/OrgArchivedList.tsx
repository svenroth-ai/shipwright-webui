/*
 * OrgArchivedList — "n archived assistants" under the org chart, and their
 * Restore (assistant-sessions WU 14A, AS-18, brief 2a.13). Archived
 * assistants are off the chart; their history stays. The link opens the
 * list; each row has Restore.
 *
 * Restore always asks Leadwright first (`state restore --preview`, through
 * the server). When the old stage is above watches (proposes, acts) a
 * confirmation names that stage and the assistants that wake on its output
 * before anything changes; only Confirm restores. A watches assistant is
 * restored right after the preview. Either way it comes back inactive with
 * its old stage (grey on the chart), and the operator switches it on later.
 * The restore itself acts with the operator secret on the server; the
 * browser sends only the record's rev (a newer record answers 412).
 *
 * Every button that makes the server run Leadwright shows a pending state
 * ("Checking…", "Restoring…") and is disabled while it runs (brief 4b).
 */

import { useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ChevronRight } from "lucide-react";

import { ApiError } from "../../lib/externalApi";
import { FormDialog } from "../common/FormDialog";
import { cliErrorText } from "../../lib/assistantApi";
import { fetchRestorePreview, restoreAssistant, type ArchivedAssistantView, type RestorePreviewView } from "../../lib/orgApi";
import { ORG_ARCHIVED_QUERY_KEY, useOrgArchived } from "../../hooks/useOrgArchived";
import { ORG_CHART_QUERY_KEY } from "../../hooks/useOrgChart";
import { ORG_ROSTER_QUERY_KEY } from "../../hooks/useOrgRoster";

type Busy = { id: string; step: "checking" | "restoring" } | null;

/** Plain words for a failed preview or restore. Exported for the tests. */
export function restoreErrorText(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 412 || err.code === "not_archived" || err.code === "unknown_lead" || err.code === "changed_meanwhile") {
      return "it changed since this list was read; the list is up to date now, try again";
    }
    if (err.code === "operator_route_refused" && err.payload.reason === "sec_fetch_site_not_same_origin") {
      // The server's operator-route guard decides (WU 4A3 owns its rule); the page only names its reason.
      return "this browser marked the request as coming from another page; open the Command Center at its own address and try again";
    }
    if (err.code === "operator_route_refused" && err.payload.reason === "origin_missing") {
      return "this browser sent no proof of where the request comes from; open the Command Center at one of its trusted addresses";
    }
    if (err.code === "operator_route_refused") return "the Command Center accepts a restore only from its own page, opened at one of its trusted addresses";
    if (err.code === "operator_route_unavailable") return "restoring is not available on this Command Center";
    if (err.code === "operator_secret_unavailable") return "Leadwright's operator secret is not set up";
    if (err.code === "cross_site_refused") return "the request came from another site and was refused";
  }
  return cliErrorText(err);
}

function names(list: { name: string }[]): string {
  const all = list.map((s) => s.name);
  return all.length <= 1 ? (all[0] ?? "") : `${all.slice(0, -1).join(", ")} and ${all[all.length - 1]}`;
}

interface ConfirmProps {
  assistant: ArchivedAssistantView;
  preview: RestorePreviewView;
  restoring: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Phone: a sheet from the bottom; wider: the centred dialog (the shared FormDialog). */
function RestoreConfirm({ assistant, preview, restoring, onConfirm, onCancel }: ConfirmProps) {
  const title = `Restore ${assistant.name}?`;
  return (
    <FormDialog
      open
      onOpenChange={(open) => (!open && !restoring ? onCancel() : undefined)}
      testId="org-restore-confirm"
      title={title}
      subtitle="Nothing changes until you confirm."
      ground="plain"
      fit
      className="fixed left-1/2 top-1/2 z-50 w-[min(460px,94vw,var(--safe-w))] -translate-x-1/2 -translate-y-1/2 rounded-[var(--radius-card,12px)] bg-[var(--color-surface,#ffffff)] p-5 shadow-[var(--shadow-modal,0_20px_60px_rgba(0,0,0,0.28))]"
      header={<Dialog.Title className="text-[15px] font-semibold text-[var(--color-text,#1a1a1a)]">{title}</Dialog.Title>}
    >
      <form onSubmit={(e) => e.preventDefault()}>
        <Dialog.Description asChild>
          <div className="org-restore-body mt-2 flex flex-col gap-2 text-[13px] text-[var(--color-text,#1a1a1a)]">
            <p data-testid="org-restore-confirm-stage">
              It comes back inactive, with its old stage <b className={`ax-stage is-${preview.stage}`}>{preview.stage}</b>. It wakes
              again only when you switch it on.
            </p>
            <p data-testid="org-restore-confirm-subscribers">
              {preview.subscribers.length === 0 ? "No assistant wakes on its output." : `These assistants wake on its output: ${names(preview.subscribers)}.`}
            </p>
          </div>
        </Dialog.Description>
        <div className="org-restore-foot mt-4 flex justify-end gap-2">
          <button type="button" className="ax-btn2" onClick={onCancel} disabled={restoring} data-testid="org-restore-cancel">
            Cancel
          </button>
          <button type="button" className="btn-primary" onClick={onConfirm} disabled={restoring} aria-busy={restoring} data-testid="org-restore-confirm-button">
            {restoring ? "Restoring…" : "Restore"}
          </button>
        </div>
      </form>
    </FormDialog>
  );
}

export function OrgArchivedList() {
  const archived = useOrgArchived(true);
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<Busy>(null);
  const [confirm, setConfirm] = useState<{ assistant: ArchivedAssistantView; preview: RestorePreviewView } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [restored, setRestored] = useState<string | null>(null);

  if (archived.isError) {
    // The state file went away after the page read it (WU 9B, from the 14A doubt review): that is
    // "not set up", which the Org page already says; nothing is archived, so this list shows nothing.
    if (archived.error instanceof ApiError && archived.error.code === "leadwright_absent") return null;
    return (
      <p className="org-note" role="alert" data-testid="org-archived-error">
        {/* The page itself names a broken state file; here only a short line, never a raw server code. */}
        Couldn't read the archived assistants. Reload the page to try again.
      </p>
    );
  }
  const list = archived.data?.archived ?? [];
  if (list.length === 0 && restored === null) return null;

  const fail = (id: string, err: unknown) => {
    setErrors((e) => ({ ...e, [id]: restoreErrorText(err) }));
    // A stale view (changed, or already restored by someone else), a refusal Leadwright based on its current
    // file, or a restore whose outcome is unknown: refresh the list, the chart and the roster, so a fresh
    // Restore starts with a fresh preview and the confirmation never shows an old picture.
    const stale = err instanceof ApiError && (err.status === 412 || ["not_archived", "unknown_lead", "invalid_state"].includes(err.code));
    if (stale || (err instanceof ApiError && err.payload.outcomeUnknown === true)) {
      for (const queryKey of [ORG_ARCHIVED_QUERY_KEY, ORG_CHART_QUERY_KEY, ORG_ROSTER_QUERY_KEY]) void queryClient.invalidateQueries({ queryKey });
    }
  };

  const restore = async (assistant: ArchivedAssistantView, rev: number) => {
    setBusy({ id: assistant.id, step: "restoring" });
    try {
      await restoreAssistant(assistant.id, rev);
      setConfirm(null);
      setRestored(assistant.name);
      await Promise.all([ORG_ARCHIVED_QUERY_KEY, ORG_CHART_QUERY_KEY, ORG_ROSTER_QUERY_KEY].map((queryKey) => queryClient.invalidateQueries({ queryKey })));
    } catch (err) {
      setConfirm(null);
      fail(assistant.id, err);
    } finally {
      setBusy(null);
    }
  };

  const start = async (assistant: ArchivedAssistantView) => {
    setErrors((e) => ({ ...e, [assistant.id]: "" }));
    setRestored(null);
    setBusy({ id: assistant.id, step: "checking" });
    let preview: RestorePreviewView;
    try {
      preview = await fetchRestorePreview(assistant.id);
    } catch (err) {
      setBusy(null);
      fail(assistant.id, err);
      return;
    }
    if (preview.stage === "watches") {
      await restore(assistant, preview.rev);
      return;
    }
    setBusy(null);
    setConfirm({ assistant, preview });
  };

  const label = `${list.length} archived assistant${list.length === 1 ? "" : "s"}`;
  return (
    <div className="org-archived" data-testid="org-archived">
      {restored !== null && (
        <p className="org-note" role="status" data-testid="org-archived-restored">
          {restored} is back on the chart, inactive. Switch it on from its page when you want it to wake again.
        </p>
      )}
      {list.length > 0 && (
        <button type="button" className="org-archived-link" aria-expanded={open} onClick={() => setOpen((o) => !o)} data-testid="org-archived-link">
          {label}
          {open ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
        </button>
      )}
      {open && list.length > 0 && (
        <div className="org-panel">
          <ul className="org-archived-list org-card org-rows" data-testid="org-archived-list">
            {list.map((a) => {
              const mine = busy?.id === a.id ? busy.step : null;
              return (
                <li key={a.id} className="org-row" data-testid="org-archived-row" data-assistant={a.id}>
                  <span className="org-archived-name">{a.name}</span>
                  <span className={`ax-stage is-${a.stage}`}>{a.stage}</span>
                  <button
                    type="button"
                    className="ax-btn2"
                    disabled={busy !== null || confirm !== null}
                    aria-busy={mine !== null}
                    onClick={() => void start(a)}
                    data-testid="org-archived-restore"
                  >
                    {mine === "checking" ? "Checking…" : mine === "restoring" ? "Restoring…" : "Restore"}
                  </button>
                  {errors[a.id] ? (
                    <span className="org-archived-err" role="alert" data-testid="org-archived-restore-error">
                      Couldn't restore: {errors[a.id]}
                    </span>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {confirm !== null && (
        <RestoreConfirm
          assistant={confirm.assistant}
          preview={confirm.preview}
          restoring={busy?.id === confirm.assistant.id && busy.step === "restoring"}
          onConfirm={() => void restore(confirm.assistant, confirm.preview.rev)}
          onCancel={() => setConfirm(null)}
        />
      )}
    </div>
  );
}
