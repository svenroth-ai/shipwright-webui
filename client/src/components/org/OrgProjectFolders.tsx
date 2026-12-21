import { useId } from "react";
import type { OnboardingView } from "../../lib/assistantWizardApi";
import { OrgSetupHelp } from "./OrgSetupHelp";
import { AssistantFormGroup } from "./assistant/AssistantFormGroup";

interface Props {
  projects: OnboardingView["projects"];
  selected: string[];
  setSelected: (ids: string[]) => void;
  folders: string;
  setFolders: (folders: string) => void;
}

export function OrgProjectFolders({ projects, selected, setSelected, folders, setFolders }: Props) {
  const id = useId();
  return <AssistantFormGroup className="org-fieldset" title="Projects eligible for observation (optional)">
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
      <p className="org-muted">Choose registered projects or enter local project folders. Each assistant still needs its own read-folder approval and observation selection.</p>
      <OrgSetupHelp topic="project eligibility">
        <p>Only projects you list are eligible. Registration in Command Center is optional. Adding a project here does not grant access to its tasks, files or sessions.</p>
      </OrgSetupHelp>
    </div>
    {projects.length === 0 && <p className="org-meta">No projects are registered. You can enter a project folder below.</p>}
    {projects.map((project) => <label key={project.id} className="org-choice sw-switch-row">
      <input type="checkbox" className="sw-switch" checked={selected.includes(project.id)}
        onChange={(event) => setSelected(event.target.checked ? [...selected, project.id] : selected.filter((key) => key !== project.id))} />
      <span>{project.name}</span>
    </label>)}
    <label className="org-field" htmlFor={id}>Additional local project folders</label>
    <p className="org-meta" id={id + "-hint"}>Enter one full folder path per line, for example <code>C:/Projects/Shipwright</code> or <code>/home/sam/projects/shipwright</code>.</p>
    <textarea className="org-control" id={id} aria-describedby={id + "-hint"} value={folders}
      onChange={(event) => setFolders(event.target.value)} />
  </AssistantFormGroup>;
}
