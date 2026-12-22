import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchClaudeFolderTrust } from "../../lib/assistantWizardApi";
import { copyText } from "../../lib/clipboard";

export function OrgClaudeTrust() {
  const [guidance, setGuidance] = useState(false);
  const [copyResult, setCopyResult] = useState("");
  const check = useQuery({
    queryKey: ["org", "claude-folder-trust", guidance],
    queryFn: ({ signal }) => fetchClaudeFolderTrust(guidance, signal),
    placeholderData: (previous) => previous,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const state = check.isError ? (guidance ? "unknown" : undefined) : check.data?.state;
  if (!state || state === "unavailable" || (state === "root_trusted" && !guidance)) return null;

  // Hide previously disclosed paths while checking access again.
  const folder = guidance && !check.isFetching && !check.isError ? check.data?.folder : undefined;
  return (
    <section className="org-card space-y-3 p-4" aria-label="Claude Code folder trust">
      <h2 className="font-semibold">Claude Code folder trust</h2>
      <p className="org-muted" role="status">
        {check.isFetching ? "Checking folder trust…" :
          state === "root_trusted" ? "Claude Code trusts this folder and the assistant work folders inside it." :
          state === "current_trusted" ? "Claude Code trusts the current assistants’ work folders. New assistants may need their own approval." :
          state === "partial" ? "Claude Code trusts some assistant work folders. Approve the remaining folders before those assistants run." :
          state === "unknown" ? "Folder trust could not be confirmed. Check again before the first Claude run." :
          "Approve the work folder in Claude Code before an assistant’s first run. You can finish setup and create assistants first."}
      </p>
      {folder && (
        <div className="space-y-2">
          <p>On the computer running Command Center, open a terminal in this folder and run <code>claude</code>. Review the folder shown by Claude Code and approve trust if you recognise it. If the folder is missing, finish Leadwright setup and create the assistant first.</p>
          <code className="block select-all [overflow-wrap:anywhere]">{folder}</code>
          <button className="btn-outline btn-row-level" type="button" onClick={async () => {
            try {
              await copyText(folder);
              setCopyResult("Folder copied.");
            } catch {
              setCopyResult("Could not copy automatically. Select the folder path to copy it.");
            }
          }}>Copy folder path</button>
          <p role="status">{copyResult}</p>
          <p className="org-muted">Approving this folder covers all assistant work folders inside it, including future ones. You can approve each assistant’s work folder individually instead.</p>
        </div>
      )}
      <div className="org-actions">
        {!guidance && (
          <button className="btn-outline btn-row-level" type="button" onClick={() => setGuidance(true)}>Show setup instructions</button>
        )}
        <button className="btn-outline btn-row-level" type="button" disabled={check.isFetching} onClick={() => {
          setCopyResult("");
          void check.refetch();
        }}>Check again</button>
      </div>
    </section>
  );
}
