import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError } from "../../lib/externalApi";
import { principalDocument, type PrincipalDraft, type PrincipalView } from "../../lib/principalApi";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { FormDialog } from "../common/FormDialog";

function problem(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 412) return "The profile changed elsewhere. Your draft is still here.";
    if (error.code === "principal_busy") return "Leadwright is updating the profile. Try again in a moment.";
    if (error.status === 413) return "The profile is too long. Shorten it before saving.";
    if (error.status === 422 || error.status === 400) return "Keep the approved learnings separate and start any sections below them with a level-two heading.";
    if (error.code === "principal_path_unsafe") return "Leadwright needs a regular profile file in the organization folder.";
    if (error.code === "operator_secret_unavailable" || error.status === 403) return "Open the Command Center with operator access to edit this profile.";
  }
  return "Could not confirm the profile. Check Leadwright setup and try again.";
}

const title = "Shared profile";
const button = "btn-outline btn-row-level";

export function PrincipalEditorButton({ afterSetup = false }: { afterSetup?: boolean }) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className={button} onClick={() => setOpen(true)} data-testid="org-principal-edit">
      {afterSetup ? "Set up shared profile (optional)" : "Edit shared profile"}
    </button>
    {open && <PrincipalEditor close={() => setOpen(false)} />}
  </>;
}

function PrincipalEditor({ close }: { close: () => void }) {
  const cache = useQueryClient();
  const document = useQuery({ queryKey: ["org", "principal"], queryFn: () => principalDocument(), retry: false,
    staleTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false });
  const [draft, setDraft] = useState<PrincipalDraft>();
  const [decision, setDecision] = useState<"reload" | "close">();
  const [saved, setSaved] = useState(false);
  const save = useMutation({
    mutationFn: (next: PrincipalDraft) => principalDocument(next),
    onSuccess: (next) => {
      cache.setQueryData(["org", "principal"], next);
      void cache.invalidateQueries({ queryKey: ["org", "shared-doc", "principal.md"] });
      setDraft(undefined);
      setSaved(true);
    },
  });
  const shown = document.isSuccess ? document.data : undefined;
  const value = draft ?? shown;
  const dirty = draft !== undefined && (draft.before !== shown?.before || draft.after !== shown?.after);
  const busy = save.isPending || document.isFetching;
  const conflict = save.error instanceof ApiError && save.error.status === 412;
  const patch = (current: PrincipalView | PrincipalDraft, field: "before" | "after", text: string) => {
    const original = current[field];
    // Browsers normalize textarea line breaks. Keep the saved document’s line ending style.
    const next = original.includes("\r\n") ? text.replace(/\r?\n/g, "\r\n") : text;
    setDraft({ revision: current.revision, before: current.before, after: current.after, [field]: next });
    setSaved(false);
  };
  const requestClose = () => {
    if (save.isPending) return;
    if (dirty) setDecision("close");
    else close();
  };
  return <FormDialog open onOpenChange={(next) => { if (!next) requestClose(); }}
    className="form-dialog-box fixed left-1/2 top-1/2 z-50 flex max-h-[90dvh] w-[min(42rem,calc(100%-2rem))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl bg-[var(--surface-form,#f8f6f3)]"
    testId="org-principal-editor" title={title} subtitle="Optional context for every assistant from its next session. This does not grant permissions.">
    <form className="flex min-h-0 flex-col" onSubmit={(event) => {
      event.preventDefault();
      if (!busy && !conflict && dirty && draft && (draft.revision !== null || draft.before.trim())) save.mutate(draft);
    }}>
      <div className="org-form min-h-0 content-start overflow-y-auto">
        {document.isPending && <p role="status">Loading the shared profile…</p>}
        {document.isError && <p role="alert">{problem(document.error)}</p>}
        {shown?.revision === null && <p>There is no shared profile yet. Add only the preferences or background you want every assistant to know.</p>}
        {value && <>
          <label className="org-field">Profile text
            <textarea className="org-control min-h-44 font-normal" rows={7} value={value.before}
              onChange={(event) => patch(value, "before", event.target.value)} placeholder="For example, use plain language and spell out deadlines." />
          </label>
          {shown?.approved && <details className="org-fieldset">
            <summary className="btn-outline btn-row-level cursor-pointer">Approved learnings (read only)</summary>
            <pre className="whitespace-pre-wrap [overflow-wrap:anywhere]">{shown.approved}</pre>
          </details>}
          {shown?.after && <label className="org-field">Other profile sections
            <textarea className="org-control min-h-28 font-normal" rows={4} value={value.after}
              onChange={(event) => patch(value, "after", event.target.value)} />
          </label>}
        </>}
        {save.isError && <p role="alert">{problem(save.error)}</p>}
        {saved && <p role="status">Shared profile saved.</p>}
      </div>
      <div className="org-actions px-4 pb-4">
        <button type="button" className={button} onClick={requestClose}>Close editor</button>
        {(conflict || document.isError) && <button type="button" className={button} disabled={busy} onClick={() => {
          if (dirty) setDecision("reload");
          else void document.refetch();
        }}>Load current profile</button>}
        {value && <button type="submit" className="btn-primary" disabled={!dirty || busy || conflict || (value.revision === null && !value.before.trim())}>
          {save.isPending ? "Saving…" : value.revision === null ? "Create profile" : "Save profile"}
        </button>}
      </div>
    </form>
    <ConfirmDialog open={decision !== undefined} title="Discard this draft?" text="Your unsaved changes will be lost."
      keepLabel="Keep editing" confirmLabel="Discard draft" testId="org-principal-discard"
      onKeep={() => setDecision(undefined)} onConfirm={() => {
        if (decision === "close") close();
        else { setDecision(undefined); setDraft(undefined); save.reset(); void document.refetch(); }
      }} />
  </FormDialog>;
}
