import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchOrgOnboarding, postOrgOnboarding } from "../../lib/assistantWizardApi";
import { FirstAssistantLink } from "./FirstAssistantLink";

const key = ["org-onboarding"] as const;
const lines = (input: string) => input.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
const folderField = "block w-full rounded border border-[var(--color-border)] bg-[var(--color-bg)] px-2 py-1";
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
  if (status.isPending) return <p role="status">Checking Leadwright setup…</p>;
  if (status.data?.setup === "ready") return <FirstAssistantLink />;
  const setup = status.data;
  const findings = save.data?.setup === "blocked" ? save.data.findings : setup?.findings ?? ["setup-unavailable"];
  return (
    <section className="org-card" aria-label="Set up Leadwright">
      <h2>Set up Leadwright</h2>
      <ul>{findings.map((finding) => <li key={finding}>{help[finding] ?? `Check the Leadwright prerequisite “${finding}” on the host.`}</li>)}</ul>
      {save.isError && <p role="alert">Setup could not be confirmed. Check again before retrying.</p>}
      {setup?.setup === "missing" && !setup.canSetup && <p>Open this page in a browser on the Command Center computer to finish local setup.</p>}
      {setup?.setup === "missing" && setup.canSetup && (
        <form className="flex flex-col gap-3" onSubmit={(e) => {
          e.preventDefault();
          save.mutate({ projectIds, skillRoots: lines(skills), syncRoots: lines(sync), syncFolderApprovals: lines(approvals) });
        }}>
          <label>Additional skill folders, one full local path per line (optional)<textarea className={folderField} value={skills} onChange={(e) => setSkills(e.target.value)} /></label>
          <label>Cloud sync roots, one full local path per line<textarea className={folderField} required value={sync} onChange={(e) => setSync(e.target.value)} /></label>
          <label>Exact synced project or worktree folders you approve (optional)<textarea className={folderField} value={approvals} onChange={(e) => setApprovals(e.target.value)} /></label>
          <fieldset>
            <legend>Projects available for observation</legend>
            {setup.projects.length === 0 && <p>No projects are registered. Add a project to Command Center before allowing observation.</p>}
            {setup.projects.map((project) => <label key={project.id} className="block">
              <input type="checkbox" checked={projectIds.includes(project.id)}
                onChange={(e) => setProjectIds(e.target.checked ? [...projectIds, project.id] : projectIds.filter((id) => id !== project.id))} />{" "}{project.name}
            </label>)}
          </fieldset>
          <button className="btn-primary" type="submit" disabled={save.isPending || status.isFetching}>{save.isPending ? "Setting up…" : "Set up Leadwright"}</button>
        </form>
      )}
      <button className="btn-outline" type="button" disabled={status.isFetching || save.isPending}
        onClick={() => { save.reset(); void status.refetch(); }}>Check again</button>
    </section>
  );
}
