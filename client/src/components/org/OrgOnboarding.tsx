import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchOrgOnboarding, postOrgOnboarding } from "../../lib/assistantWizardApi";
import { FirstAssistantLink } from "./FirstAssistantLink";
import { OrgSetupHelp } from "./OrgSetupHelp";
import { Sheet } from "./assistant/assistantBits";

const key = ["org-onboarding"] as const;
const lines = (input: string) => input.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
const help: Record<string, string> = {
  "daemon-config": "Leadwright needs its local organisation configuration.",
  "setup-input": "Choose Local only or enter the full paths of the cloud folders to protect.",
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
  const [folderMode, setFolderMode] = useState<"protected" | "local">();
  const validFolders = folderMode === "local" || (folderMode === "protected" && lines(sync).length > 0);
  const save = useMutation({ mutationFn: postOrgOnboarding, onSettled: () => void cache.invalidateQueries({ queryKey: key }) });
  if (status.isPending) return <p className="org-note" data-testid="org-page-not-installed" role="status">Checking Leadwright setup…</p>;
  if (status.data?.setup === "ready") return <Sheet title="Leadwright" testId="org-first-assistant-panel"><FirstAssistantLink /></Sheet>;
  const setup = status.isError ? undefined : status.data;
  const findings = save.data?.setup === "blocked" ? save.data.findings : setup?.findings ?? ["setup-unavailable"];
  const outcomeUnknown = save.isError || save.data?.findings.includes("setup-call-failed") === true;
  const setupAllowed = setup?.setup === "missing" && setup.canSetup;
  const needsSkill = findings.includes("observer-skill-missing");
  const busy = save.isPending || status.isFetching;
  return (
    <Sheet title="Set up Leadwright" testId="org-page-not-installed">
      <form className="org-form max-w-2xl" onSubmit={(e) => {
        e.preventDefault();
        if (setupAllowed && !outcomeUnknown && !busy && validFolders) {
          save.mutate({ projectIds, skillRoots: lines(skills), syncRoots: folderMode === "local" ? [] : lines(sync), ...(folderMode === "local" ? { localOnly: true } : {}) });
        }
      }}>
      {findings.length > 0 && <ul className="org-muted space-y-1">{findings.map((finding) => <li key={finding}>{help[finding] ?? `Check the Leadwright prerequisite “${finding}” on the host.`}</li>)}</ul>}
      {save.isError && <p role="alert">Setup could not be confirmed. Check again before retrying.</p>}
      {save.isPending && <p className="org-muted" role="status">Checking the host and securing local credentials. This can take up to two minutes.</p>}
      {setup?.setup === "missing" && !setup.canSetup && <p>Open this page in a browser on the Command Center computer to finish local setup.</p>}
      {setupAllowed && (
        <>
          <fieldset className="org-fieldset">
            <legend>Cloud folder protection</legend>
            <p className="org-muted">Protect the top-level folders that OneDrive, Dropbox or another app syncs on this computer. You grant individual folder access when you set up each assistant.</p>
            <label className="org-choice">
              <input type="radio" name="org-folder-mode" checked={folderMode === "protected"} onChange={() => setFolderMode("protected")} />
              <span>Protect cloud folders</span>
            </label>
            <label className="org-choice">
              <input type="radio" name="org-folder-mode" checked={folderMode === "local"} onChange={() => setFolderMode("local")} />
              <span>Local only. This computer has no synced folders for Leadwright to protect.</span>
            </label>
          </fieldset>
          {folderMode === "protected" && (
          <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
            <label className="org-field" htmlFor="org-setup-sync">Cloud folders on this computer</label>
            <OrgSetupHelp topic="cloud folders">
              <p>Use the top-level folder where your cloud app puts synced files. This helps Leadwright recognise folders that require separate approval. Listing a folder grants no access.</p>
              <p className="mt-1">Examples, if present:</p>
              <code className="block [overflow-wrap:anywhere]">C:\Users\Sam\OneDrive</code>
              <code className="block [overflow-wrap:anywhere]">/home/sam/Dropbox</code>
            </OrgSetupHelp>
            <p className="org-meta col-span-full" id="org-setup-sync-note">Enter one full path per line for each top-level synced folder.</p>
            <textarea className="org-control col-span-full" id="org-setup-sync" aria-describedby="org-setup-sync-note" required value={sync} onChange={(e) => setSync(e.target.value)} />
          </div>
          )}
          <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
            <label className="org-field" htmlFor="org-setup-skills">Additional skill folders {needsSkill ? "(required)" : "(optional)"}</label>
            <OrgSetupHelp topic="skill folders">
              <p>{needsSkill ? "The bundled Observer is unavailable. Enter an existing skill folder." : "Leave blank to use the bundled Observer skill."} Adding a folder makes the skills in it available to select.</p>
              <p className="mt-1">For example, a folder containing an Observer skill:</p>
              <code className="block [overflow-wrap:anywhere]">C:\Skills</code>
            </OrgSetupHelp>
            <textarea className="org-control col-span-full" id="org-setup-skills" required={needsSkill} value={skills} onChange={(e) => setSkills(e.target.value)} />
          </div>
          <fieldset className="org-fieldset">
            <legend>Projects available for observation (optional)</legend>
            <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
              <p className="org-muted">Choose which projects may be offered to assistants. Each assistant still needs its own read folders and observation selection.</p>
              <OrgSetupHelp topic="project selection">
                <p>For example, choose Example Project here, then allow one of its Codex sessions in the assistant wizard. Choosing the project here alone grants no assistant access.</p>
              </OrgSetupHelp>
            </div>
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
          <button className="btn-primary" type="submit" disabled={busy || outcomeUnknown || !validFolders}>{save.isPending ? "Setting up…" : "Set up Leadwright"}</button>}
      </div>
      </form>
    </Sheet>
  );
}
