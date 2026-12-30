import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError } from "../../lib/externalApi";
import { principalDocument, type PrincipalDraft, type PrincipalView } from "../../lib/principalApi";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { FormDialog } from "../common/FormDialog";
import { RawMarkdownField } from "../external/SmartViewer/RawMarkdownField";
import { MarkdownDiffView } from "../external/SmartViewer/MarkdownDiffView";
import { useUnloadPrompt } from "../external/SmartViewer/keptDraft";
import { fromSurfaceText, toSurfaceText } from "../../lib/rawTextFidelity";

function problem(error: unknown, conventions: boolean): string {
  const subject = conventions ? "working practices" : "profile";
  if (error instanceof ApiError) {
    if (error.status === 412) return `The ${subject} changed elsewhere. Your draft is still here.`;
    if (error.code === "principal_busy") return `Leadwright is updating the ${subject}. Try again in a moment.`;
    if (error.status === 413) return `The ${subject} document is too long. Shorten it before saving.`;
    if (error.status === 422 || error.status === 400) return conventions ? "Enter valid working practices before saving." : "Keep the approved learnings separate and start any sections below them with a level-two heading.";
    if (error.code === "principal_path_unsafe") return `Leadwright needs a regular ${subject} file in the organization folder.`;
    if (error.code === "operator_secret_unavailable" || error.status === 403) return `Open the Command Center with operator access to edit the ${subject}.`;
  }
  return `Could not confirm the ${subject}. Check Leadwright setup and try again.`;
}

const button = "btn-outline btn-row-level";

export function PrincipalEditorButton({ afterSetup = false, conventions = false, primary = false }: { afterSetup?: boolean; conventions?: boolean; primary?: boolean }) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className={primary ? "btn-primary" : button} onClick={() => setOpen(true)} data-testid={conventions ? "org-conventions-edit" : "org-principal-edit"}>
      {conventions ? "Edit working practices" : afterSetup ? "Set up shared profile" : "Edit shared profile"}
    </button>
    {open && <PrincipalEditor conventions={conventions} close={() => setOpen(false)} />}
  </>;
}

function PrincipalEditor({ close, conventions }: { close: () => void; conventions: boolean }) {
  const kind = conventions ? "conventions" : "profile";
  const title = conventions ? "Shared working practices" : "Shared profile";
  const key = ["org", conventions ? "conventions" : "principal"];
  const file = conventions ? "conventions.md" : "sharedprofile.md";
  const cache = useQueryClient();
  const document = useQuery({ queryKey: key, queryFn: () => principalDocument(undefined, kind), retry: false,
    staleTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false });
  const [draft, setDraft] = useState<PrincipalDraft>();
  const [decision, setDecision] = useState<"reload" | "close">();
  const save = useMutation({
    mutationFn: (next: PrincipalDraft) => principalDocument(next, kind),
    onSuccess: (next) => {
      cache.setQueryData(key, next);
      void cache.invalidateQueries({ queryKey: ["org", "shared-doc", file] });
      close();
    },
  });
  const shown = document.isSuccess ? document.data : undefined;
  const value = draft ?? shown;
  const dirty = draft !== undefined && (draft.before !== shown?.before || draft.after !== shown?.after);
  const busy = save.isPending || document.isFetching;
  const conflict = save.error instanceof ApiError && save.error.status === 412;
  useUnloadPrompt(dirty || save.isPending);
  const patch = (current: PrincipalView | PrincipalDraft, field: "before" | "after", text: string) => {
    const original = shown?.[field] ?? current[field];
    const next = fromSurfaceText(original, text);
    setDraft({ revision: current.revision, before: current.before, after: current.after, [field]: next });
  };
  const requestClose = () => {
    if (save.isPending) return;
    if (dirty) setDecision("close");
    else close();
  };
  return <FormDialog ground="leadwright" open onOpenChange={(next) => { if (!next) requestClose(); }}
    className="form-dialog-box fixed left-1/2 top-1/2 z-50 flex max-h-[90dvh] w-[min(42rem,calc(100%-2rem))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl bg-[var(--surface-form,#f8f6f3)]"
    testId="org-principal-editor" title={title} subtitle={conventions ? "Describe shared working practices, such as review and handover routines. Applies from the next session." : "Optional preferences and background for every assistant from its next session. This does not grant permissions."}>
    <form className="flex min-h-0 flex-col" onSubmit={(event) => {
      event.preventDefault();
      if (!busy && !conflict && dirty && draft && (draft.revision !== null || draft.before.trim())) save.mutate(draft);
    }}>
      <div className="org-form min-h-0 content-start overflow-y-auto">
        {document.isPending && <p role="status">Loading the document…</p>}
        {document.isError && <p role="alert">{problem(document.error, conventions)}</p>}
        {shown?.revision === null && <p>{conventions ? "Add the working practices every assistant should follow." : "There is no shared profile yet. Add only the preferences or background you want every assistant to know."}</p>}
        {value && <>
          <RawMarkdownField label={conventions ? "Working practices" : "Profile text"} rows={7} value={toSurfaceText(value.before)} readOnly={busy}
            onChange={(text) => patch(value, "before", text)} placeholder={conventions ? "For example, review drafts together before handing them over." : "For example, use plain language and spell out deadlines."} />
          {shown?.approved && <details className="org-fieldset">
            <summary className="btn-outline btn-row-level cursor-pointer">Approved learnings (read only)</summary>
            <pre className="whitespace-pre-wrap [overflow-wrap:anywhere]">{shown.approved}</pre>
          </details>}
          {shown?.after && <RawMarkdownField label="Other profile sections" rows={4} value={toSurfaceText(value.after)}
            hint="Start each section below approved learnings with a level-two heading. Use the Heading 2 button or type ## followed by the section name."
            readOnly={busy} onChange={(text) => patch(value, "after", text)} />}
          {dirty && shown && <details className="org-fieldset">
            <summary className="btn-outline btn-row-level cursor-pointer">Compare changes</summary>
            {value.before !== shown.before && <div aria-label="Profile text changes" role="region">
              <MarkdownDiffView original={toSurfaceText(shown.before)} edited={toSurfaceText(value.before)} />
            </div>}
            {value.after !== shown.after && <div aria-label="Other profile section changes" role="region">
              <MarkdownDiffView original={toSurfaceText(shown.after)} edited={toSurfaceText(value.after)} />
            </div>}
          </details>}
        </>}
        {save.isError && <p role="alert">{problem(save.error, conventions)}</p>}
      </div>
      <div className="org-actions px-4 pb-4">
        <button type="button" className={button} onClick={requestClose}>Close editor</button>
        {(conflict || document.isError) && <button type="button" className={button} disabled={busy} onClick={() => {
          if (dirty) setDecision("reload");
          else void document.refetch();
        }}>{conventions ? "Load current practices" : "Load current profile"}</button>}
        {value && <button type="submit" className="btn-primary" disabled={!dirty || busy || conflict || (value.revision === null && !value.before.trim())}>
          {save.isPending ? "Saving…" : conventions ? "Save practices" : value.revision === null ? "Create profile" : "Save profile"}
        </button>}
      </div>
    </form>
    <ConfirmDialog leadwright open={decision !== undefined} title="Discard this draft?" text="Your unsaved changes will be lost."
      keepLabel="Keep editing" confirmLabel="Discard draft" testId="org-principal-discard"
      onKeep={() => setDecision(undefined)} onConfirm={() => {
        if (decision === "close") close();
        else { setDecision(undefined); setDraft(undefined); save.reset(); void document.refetch(); }
      }} />
  </FormDialog>;
}
