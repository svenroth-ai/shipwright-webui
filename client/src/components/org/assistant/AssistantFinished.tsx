/* Approved and rejected outputs in the assistant's Activity history. The API supplies the newest 100. */
import { useQueryClient } from "@tanstack/react-query";
import { assistantKeys, type AssistantOutputView, type AssistantPageView } from "../../../lib/assistantApi";

function dateText(at: string): string {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return at;
  const year = d.getFullYear() === new Date().getFullYear() ? undefined : "numeric";
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short", year });
}

function OutputRow({ output }: { output: AssistantOutputView }) {
  const rejected = output.status === "rejected";
  return (
    <div className="org-row" data-testid="assistant-finished-row" data-output-id={output.id}>
      <span className="org-meta">{dateText(output.at)}</span>
      <span className={rejected ? "ax-state is-idle" : "ax-state is-ok"}>{output.status}</span>
      <span className="org-row-main" title={output.ref ?? undefined}>
        {output.name}
        {output.ref !== null && ` · ${output.ref}`}
        {rejected && output.reason !== null && ` · ${output.reason}`}
      </span>
    </div>
  );
}

export function AssistantFinished({ view }: { view: AssistantPageView }) {
  const client = useQueryClient();
  return <section aria-label="Finished outputs" data-testid="assistant-finished">
    {view.finishedError !== null ? (
      <p role="alert" data-testid="assistant-finished-error">Outputs could not be loaded. <button type="button" className="btn-outline" onClick={() => void client.invalidateQueries({queryKey:assistantKeys.page(view.id)})}>Try again</button></p>
    ) : view.finishedTotal === 0 ? (
      <p className="org-muted" data-testid="assistant-finished-empty">Nothing finished yet.</p>
    ) : (
      <>
        {view.finished.map(output => <OutputRow key={output.id} output={output} />)}
        {view.finishedTotal > view.finished.length && <p className="org-meta">Showing the newest {view.finished.length} of {view.finishedTotal}.</p>}
      </>
    )}
  </section>;
}
