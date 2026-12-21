import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { setupAccessHelp, setupFindingText, useOrgOnboardingStatus } from "../../hooks/useOrgOnboardingStatus";
import { ApiError } from "../../lib/externalApi";
import { postOrgFolderAdditions } from "../../lib/assistantWizardApi";
import { OrgProjectFolders } from "../org/OrgProjectFolders";
import { pathLines } from "../wizard/AssistantWizard/assistantWizardState";

export function LeadwrightFolderAdditions() {
  const status = useOrgOnboardingStatus();
  const [skillFolders, setSkillFolders] = useState("");
  const [projectFolders, setProjectFolders] = useState("");
  const [projectIds, setProjectIds] = useState<string[]>([]);
  const save = useMutation({
    mutationFn: postOrgFolderAdditions,
    onSuccess: (result) => {
      if (result.setup !== "ready") return;
      setSkillFolders("");
      setProjectFolders("");
      setProjectIds([]);
    },
  });
  const skillRoots = pathLines(skillFolders);
  const folders = pathLines(projectFolders);
  const additions = skillRoots.length + folders.length + projectIds.length > 0;
  const ready = !status.isError && status.data?.setup === "ready";
  const accessLost = save.error instanceof ApiError && save.error.code === "setup-access-required";
  const accessRequired = accessLost || status.data?.findings.includes("setup-access-required") === true;
  const canAdd = ready && status.data?.canSetup === true && !accessLost;
  const invalid = save.error instanceof ApiError && save.error.status === 400 && save.error.code === "invalid_setup";
  const unknown = (save.isError && !invalid && !accessLost) || save.data?.findings.includes("setup-call-failed") === true;
  const busy = status.isFetching || save.isPending;
  return <div className="settings-surface lw-form-surface">
    <form className="org-form" aria-label="Add skill and project folders" onSubmit={(event) => {
      event.preventDefault();
      if (canAdd && additions && !busy && !unknown) save.mutate({ skillRoots, projectIds, projectFolders: folders });
    }}>
      {status.isPending ? <p role="status">Checking Leadwright setup…</p>
        : accessRequired ? <p role="alert">{setupAccessHelp}</p>
        : status.isError || !ready ? <p role="alert">Leadwright setup could not be confirmed. Check the organisation setup before adding folders.</p>
        : !canAdd ? <p>{setupAccessHelp}</p>
        : <>
          <label className="org-field" htmlFor="leadwright-add-skill-folders">Additional skill search folders</label>
          <p className="org-meta" id="leadwright-add-skill-folders-note">Enter one full path per line from the computer running Command Center, such as <code>C:/Skills</code>.
            Use the assistant’s Skill setting in Org to switch its one active skill. Adding folders keeps its current skill.</p>
          <textarea className="org-control" id="leadwright-add-skill-folders" aria-describedby="leadwright-add-skill-folders-note"
            value={skillFolders} onChange={(event) => setSkillFolders(event.target.value)} />
          <OrgProjectFolders projects={status.data?.projects ?? []} selected={projectIds} setSelected={setProjectIds}
            folders={projectFolders} setFolders={setProjectFolders} />
        </>}
      {save.isPending && <p role="status">Adding folders…</p>}
      {save.data?.setup === "ready" && <p role="status">Folder settings saved. If Leadwright is running, restart it in Org to use the updated configuration.</p>}
      {save.data?.setup === "blocked" && <ul role="alert" className="org-muted space-y-1">{save.data.findings.map((finding) =>
        <li key={finding}>{finding === "setup-input" ? "Use full local folder paths and keep each list within 32 entries." : setupFindingText(finding)}</li>)}</ul>}
      {invalid && <p role="alert">Use full local folder paths and keep each list within 32 entries.</p>}
      {save.isError && !invalid && !accessLost && <p role="alert">The folder change could not be confirmed. Check setup before trying again.</p>}
      <div className="org-actions">
        {(!canAdd || unknown) && !status.isPending &&
          <button className="btn-outline btn-row-level" type="button" disabled={busy}
            onClick={() => { save.reset(); void status.refetch(); }}>Check again</button>}
        {canAdd && <button className="btn-primary" type="submit" disabled={!additions || busy || unknown}>Add folders</button>}
      </div>
    </form>
  </div>;
}
