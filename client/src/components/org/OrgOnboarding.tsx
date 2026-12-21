import { useState } from "react";
import { AssistantFormGroup } from "./assistant/AssistantFormGroup";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ORG_ONBOARDING_QUERY_KEY, setupAccessHelp, setupFindingText, useOrgOnboardingStatus } from "../../hooks/useOrgOnboardingStatus";
import { ORG_SETUP_PRESENCE_QUERY_KEY } from "../../hooks/useShowOrg";
import { ApiError } from "../../lib/externalApi";
import { postOrgOnboarding } from "../../lib/assistantWizardApi";
import { PrincipalEditorButton } from "./PrincipalEditor";
import { FirstAssistantLink } from "./FirstAssistantLink";
import { OrgProjectFolders } from "./OrgProjectFolders";
import { OrgSetupHelp } from "./OrgSetupHelp";
import { Sheet } from "./assistant/assistantBits";

const lines = (input: string) => input.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);

export function OrgOnboarding() {
  const cache = useQueryClient();
  const status = useOrgOnboardingStatus();
  const [projectIds, setProjectIds] = useState<string[]>([]);
  const [projectFolders, setProjectFolders] = useState("");
  const [skills, setSkills] = useState("");
  const [sync, setSync] = useState("");
  const [folderMode, setFolderMode] = useState<"protected" | "local">();
  const validFolders = folderMode === "local" || (folderMode === "protected" && lines(sync).length > 0);
  const save = useMutation({ mutationFn: postOrgOnboarding, onSuccess: (result) => {
    if (result.setup === "ready" && status.data) {
      void cache.cancelQueries({ queryKey: ORG_SETUP_PRESENCE_QUERY_KEY });
      cache.setQueryData(ORG_SETUP_PRESENCE_QUERY_KEY, true);
      cache.setQueryData(ORG_ONBOARDING_QUERY_KEY, { ...status.data, ...result });
    }
  }, onSettled: () => void cache.invalidateQueries({ queryKey: ORG_ONBOARDING_QUERY_KEY }) });
  if (status.isPending) return <p className="org-note" data-testid="org-page-not-installed" role="status">Checking Leadwright setup…</p>;
  if (status.data?.setup === "ready") return <Sheet title="Welcome to Org" testId="org-first-assistant-panel"><FirstAssistantLink /><div className="org-row"><PrincipalEditorButton afterSetup /></div></Sheet>;
  const setup = status.isError ? undefined : status.data;
  const findings = setup?.findings ?? ["setup-unavailable"];
  const saveFindings = save.data?.setup === "blocked" ? save.data.findings : [];
  const invalid = save.error instanceof ApiError && save.error.status === 400 && save.error.code === "invalid_setup";
  const accessLost = save.error instanceof ApiError && save.error.code === "setup-access-required";
  const outcomeUnknown = (save.isError && !invalid && !accessLost) || save.data?.findings.includes("setup-call-failed") === true;
  const setupAllowed = setup?.setup === "missing" && setup.canSetup && !accessLost;
  const needsSkill = findings.includes("observer-skill-missing") || saveFindings.includes("observer-skill-missing");
  const busy = save.isPending || status.isFetching;
  return (
    <Sheet title="Set up Leadwright" testId="org-page-not-installed">
      <form data-leadwright-form="" className="org-form max-w-2xl" onSubmit={(e) => {
        e.preventDefault();
        if (setupAllowed && !outcomeUnknown && !busy && validFolders) {
          save.mutate({ projectIds, ...(lines(projectFolders).length > 0 ? { projectFolders: lines(projectFolders) } : {}), skillRoots: lines(skills), syncRoots: folderMode === "local" ? [] : lines(sync), ...(folderMode === "local" ? { localOnly: true } : {}) });
        }
      }}>
      {findings.length > 0 && !accessLost && <ul className="org-muted space-y-1">{findings.map((finding) => <li key={finding}>{setupFindingText(finding)}</li>)}</ul>}
      {setup?.setup === "missing" && !setup.canSetup && <p>{setupAccessHelp}</p>}
      {setupAllowed && (
        <>
          <p className="org-muted">Enter folder paths from the computer running Command Center.</p>
          <AssistantFormGroup className="org-fieldset" title="Cloud folder protection">
            <p className="org-muted">Protect the top-level folders that OneDrive, Dropbox or another app syncs on the host computer. You grant individual folder access when you set up each assistant.</p>
            <label className="org-choice">
              <input type="radio" name="org-folder-mode" checked={folderMode === "protected"} onChange={() => setFolderMode("protected")} />
              <span>Protect cloud folders</span>
            </label>
            <label className="org-choice">
              <input type="radio" name="org-folder-mode" checked={folderMode === "local"} onChange={() => setFolderMode("local")} />
              <span>Local only. The host has no synced folders to protect.</span>
            </label>
          </AssistantFormGroup>
          {folderMode === "protected" && (
          <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
            <label className="org-field" htmlFor="org-setup-sync">Cloud folders on the host</label>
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
              <p>{needsSkill ? "Watcher support is unavailable. To set up other assistants, enter an existing skill folder." : "Leave blank if you are starting with a watcher."} Adding a folder makes the skills in it available to select.</p>
              <p className="mt-1">For example, a folder containing your existing skills:</p>
              <code className="block [overflow-wrap:anywhere]">C:\Skills</code>
            </OrgSetupHelp>
            <textarea className="org-control col-span-full" id="org-setup-skills" required={needsSkill} value={skills} onChange={(e) => setSkills(e.target.value)} />
          </div>
          <OrgProjectFolders projects={setup.projects} selected={projectIds} setSelected={setProjectIds}
            folders={projectFolders} setFolders={setProjectFolders} />
        </>
      )}
      {invalid && <p role="alert">Use full project paths on the host and keep the project list within 32 entries.</p>}
      {saveFindings.length > 0 && <ul className="org-muted space-y-1" role="alert">{saveFindings.map((finding) => <li key={finding}>{setupFindingText(finding)}</li>)}</ul>}
      {accessLost && <p role="alert">{setupAccessHelp}</p>}
      {save.isError && !invalid && !accessLost && <p role="alert">Setup could not be confirmed. Check again before retrying.</p>}
      {save.isPending && <p className="org-muted" role="status">Checking the host and securing local credentials. This can take up to two minutes.</p>}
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
