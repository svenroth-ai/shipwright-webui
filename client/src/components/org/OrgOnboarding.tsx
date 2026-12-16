import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchOrgOnboarding, postOrgOnboarding } from "../../lib/assistantWizardApi";
import { FirstAssistantLink } from "./FirstAssistantLink";
import { Sheet } from "./assistant/assistantBits";

const key = ["org-onboarding"] as const;
const lines = (input: string) => input.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
const help: Record<string, string> = {
  "daemon-config": "Leadwright needs its local organisation configuration.",
  "setup-input": "Enter full local paths. Include at least one skill folder and one sync root.",
  "setup-folders": "Use existing local directories with no links or junctions in their paths.",
  "setup-unavailable": "Check that a compatible Leadwright is installed on the host and try again.",
  "setup-call-failed": "Leadwright did not confirm the request. Check the current setup before retrying.",
  "setup-layout": "Leadwright could not verify its local organisation folder.",
  "setup-prerequisites": "Leadwright could not finish checking host prerequisites.",
  "setup-publish": "Leadwright could not publish the new settings. Check the current setup before retrying.",
  "install-missing": "Install Leadwright and Shipwright Skill Check beside Command Center, then redeploy Command Center on the host.",
  "observer-skill-missing": "The installed Leadwright is missing the Observer skill. Update the host installation or enter an existing skill folder.",
  "skill-check-root-unset": "The host configuration needs a trusted Shipwright Skill Check checkout.",
  "skill-check-root-unusable": "Install Shipwright Skill Check beside Leadwright or set its location in the host deployment.",
  "skill-check-python-missing": "Install Python 3.10 or later on the host to enable skill checks.",
  credentials: "The local operator and daemon credentials could not be verified.",
};

export function OrgOnboarding() {
  const cache = useQueryClient();
  const status = useQuery({ queryKey: key, queryFn: fetchOrgOnboarding, retry: false });
  const [projectIds, setProjectIds] = useState<string[]>([]);
  const [skills, setSkills] = useState("");
  const [sync, setSync] = useState("");
  const [approvals, setApprovals] = useState("");
  const save = useMutation({ mutationFn: postOrgOnboarding, onSettled: () => void cache.invalidateQueries({ queryKey: key }) });
  if (status.isPending) return <p className="org-note" data-testid="org-page-not-installed" role="status">Checking Leadwright setup…</p>;
  if (status.data?.setup === "ready") return <Sheet title="Leadwright" testId="org-first-assistant-panel"><FirstAssistantLink /></Sheet>;
  const setup = status.isError ? undefined : status.data;
  const findings = save.data?.setup === "blocked" ? save.data.findings : setup?.findings ?? ["setup-unavailable"];
  const outcomeUnknown = save.isError || save.data?.findings.includes("setup-call-failed") === true;
  const setupAllowed = setup?.setup === "missing" && setup.canSetup;
  const busy = save.isPending || status.isFetching;
  return (
    <Sheet title="Set up Leadwright" testId="org-page-not-installed">
      <form className="org-form max-w-2xl" onSubmit={(e) => {
        e.preventDefault();
        if (setupAllowed && !outcomeUnknown && !busy) {
          save.mutate({ projectIds, skillRoots: lines(skills), syncRoots: lines(sync), syncFolderApprovals: lines(approvals) });
        }
      }}>
      {findings.length > 0 && <ul className="org-muted space-y-1">{findings.map((finding) => <li key={finding}>{help[finding] ?? `Check the Leadwright prerequisite “${finding}” on the host.`}</li>)}</ul>}
      {save.isError && <p role="alert">Setup could not be confirmed. Check again before retrying.</p>}
      {save.isPending && <p className="org-muted" role="status">Checking the host and securing local credentials. This can take up to two minutes.</p>}
      {setup?.setup === "missing" && !setup.canSetup && <p>Open this page in a browser on the Command Center computer to finish local setup.</p>}
      {setupAllowed && (
        <>
          <label className="org-field">Additional skill folders, one full local path per line (optional)<textarea className="org-control" value={skills} onChange={(e) => setSkills(e.target.value)} /></label>
          <label className="org-field">Cloud sync roots, one full local path per line<textarea className="org-control" required value={sync} onChange={(e) => setSync(e.target.value)} /></label>
          <label className="org-field">Exact synced project or worktree folders you approve (optional)<textarea className="org-control" value={approvals} onChange={(e) => setApprovals(e.target.value)} /></label>
          <fieldset className="org-fieldset">
            <legend>Projects available for observation</legend>
            {setup.projects.length === 0 && <p>No projects are registered. Add a project to Command Center before allowing observation.</p>}
            {setup.projects.map((project) => <label key={project.id} className="org-choice sw-switch-row">
              <input type="checkbox" className="sw-switch" checked={projectIds.includes(project.id)}
                onChange={(e) => setProjectIds(e.target.checked ? [...projectIds, project.id] : projectIds.filter((id) => id !== project.id))} /><span>{project.name}</span>
            </label>)}
          </fieldset>
        </>
      )}
      <div className="org-actions">
        <button className="btn-outline btn-row-level" type="button" disabled={busy}
          onClick={() => { save.reset(); void status.refetch(); }}>Check again</button>
        {setupAllowed &&
          <button className="btn-primary" type="submit" disabled={busy || outcomeUnknown}>{save.isPending ? "Setting up…" : "Set up Leadwright"}</button>}
      </div>
      </form>
    </Sheet>
  );
}
