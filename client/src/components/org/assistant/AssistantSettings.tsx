/*
 * AssistantSettings — the assistant page's Settings sheet (assistant-sessions
 * WU 14B, AS-9, mockup 07 markers 1-3): one row per wizard setting, read
 * from Leadwright's state file. Under "Approved by" an assistant approver
 * gets WU 6's "Trust its approvals" switch (`AssistantTrust`).
 *
 * WU 9B (AS-14): each row's Edit opens the same wizard step as a dialog
 * (`SettingsEditDialog`); "Runs" and "Delivers" share one dialog, as they
 * share one Leadwright group (wake-output), and so do "Reads" and "Writes"
 * (roots). Status follows mockup 07 marker 3 instead of an Edit: inline
 * "Make inactive" / "Make active" and "Archive…" (asks once; an archived
 * assistant leaves the chart, so the page goes back to /org; Restore is on
 * the Org page). The stage is switched directly on its row: a click is one
 * `state update --group stage` with the page's rev as If-Match (raising the
 * stage asks once inline first), pending while the CLI runs; a lost race
 * says so and the page shows the new state.
 */

import { useId, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { BookOpen, Clock, Cpu, Folder, GitBranch, MessagesSquare, Pause, User, Wallet, ShieldCheck, Send, type LucideIcon } from "lucide-react";

import type { AssistantPageView, AssistantWakeView } from "../../../lib/assistantApi";
import { scheduleDescription } from "../../../lib/assistantSchedules";
import { editErrorText, isConflict } from "../../../lib/assistantEditApi";
import { NavList } from "../../common/NavList";
import { SettingsSideNav } from "../../settings/SettingsSideNav";
import { useEffectiveAssistantModels } from "../../../hooks/useAssistantModelCatalogue";
import { modelLabel } from "../../../lib/chatModelNames";
import { useWidthClass } from "../../../hooks/useWidthClass";
import { SegmentedControl } from "../../common/SegmentedControl";
import { ProfileRowContent, Sheet } from "./assistantBits";
import { AssistantScheduleEditor } from "./AssistantScheduleEditor";
import { AssistantContextAssignments } from "../OrgContexts";
import { AssistantApprovedRun } from "./AssistantApprovedRun";
import { ReportingLineDialog } from "./ReportingLineDialog";
import { AssistantTrust } from "./AssistantTrust";
import { SettingsEditDialog, useSaveSettings, type SettingsGroup } from "./AssistantEditDialog";

const EVENT_TEXT: Record<string, string> = {
  triage_entry: "When a triage entry arrives",
  campaign_stopped: "When a campaign stops",
  watched_session_stopped: "When a watched session stops",
  task_done: "When a task is done",
  file_changed: "When a watched file or folder changes",
};

export function wakeText(wake: AssistantWakeView): string {
  if (wake.schedule !== null) {
    const interval = /^\*\/(\d+) \* \* \* \*$/.exec(wake.schedule);
    if (interval) return `Every ${interval[1]} minutes`;
    const daily = /^(\d+) (\d+) \* \* (\*|1-5)$/.exec(wake.schedule);
    if (daily) return `${daily[3] === "1-5" ? "Weekdays" : "Every day"} at ${daily[2].padStart(2,"0")}:${daily[1].padStart(2,"0")}`;
    return `On a custom schedule (${wake.schedule})`;
  }
  if (wake.event === "output_approved") return `When ${wake.from?.name ?? "another assistant"}'s output is approved`;
  if (wake.event !== null) return EVENT_TEXT[wake.event] ?? `On the event ${wake.event}`;
  return "not set";
}

function rootsText(roots: string[], none: string): string {
  return roots.length === 0 ? none : `${roots.join(", ")}, and its own folder`;
}

const STAGES = ["watches", "proposes", "acts"] as const;

function SettingRow({ icon, label, value, edit, editLabel, onEdit }: { icon: LucideIcon; label: string; value: ReactNode; edit: string; editLabel?: string; onEdit: () => void }) {
  const id = useId();
  return <button type="button" className="assistant-summary-row assistant-setting-link" data-testid={`assistant-edit-${edit.replace(/\s+/g, "-")}`} aria-labelledby={id+"-action"} aria-describedby={id+"-title "+id+"-value"} onClick={onEdit}>
    <span className="sr-only" id={id+"-action"}>{editLabel ?? `Edit ${edit}`}</span>
    <ProfileRowContent icon={icon} title={label} description={value} titleId={id+"-title"} descriptionId={id+"-value"} />
  </button>;
}

function SettingDisclosure({ icon, label, value, children }: { icon: LucideIcon; label: string; value: string; children: ReactNode }) {
  return <details className="assistant-setting-disclosure">
    <summary className="assistant-summary-row"><ProfileRowContent icon={icon} title={label} description={value} /></summary>
    <div className="assistant-setting-details">{children}</div>
  </details>;
}

type Stage = (typeof STAGES)[number];
const RAISE_TEXT: Record<Exclude<Stage, "watches">, string> = {
  proposes: "It will propose outputs for approval.",
  acts: "It will act on its own within its folders and budget.",
};

/**
 * The stage, switched directly on its row (AS-14): three segments, the current one pressed.
 * Lowering is one click. Raising (more autonomy) asks once inline, the same friction as
 * restoring an archived assistant that comes back proposing or acting (WU 14A).
 */
function StageSwitch({ view }: { view: AssistantPageView }) {
  const save = useSaveSettings(view.id);
  const [confirming, setConfirming] = useState<Exclude<Stage, "watches"> | null>(null);
  const pending = save.isPending ? save.variables?.change.stage : undefined;
  const send = (stage: Stage) => {
    setConfirming(null);
    save.mutate({ group: "stage", rev: view.rev, change: { stage } });
  };
  const pick = (stage: Stage) => {
    if (stage === view.stage) return setConfirming(null);
    if (stage !== "watches" && STAGES.indexOf(stage) > STAGES.indexOf(view.stage)) return setConfirming(stage);
    send(stage);
  };
  return (
    <div className="flex min-w-0 flex-col items-start gap-2">
      <span aria-busy={save.isPending || undefined}>
        {/* Manual activation: an arrow key moves the focus only, a choice is a click or Enter, because it writes. */}
        <SegmentedControl
          label="Stage"
          testId="assistant-stage"
          className="assistant-stage"
          manual
          disabled={save.isPending}
          value={view.stage}
          onChange={pick}
          options={STAGES.map((stage) => ({
            value: stage,
            label: <>{stage === view.stage && <span className="assistant-stage-check" aria-hidden="true">✓</span>}{pending === stage ? `${stage}…` : stage}</>,
            testId: `assistant-stage-${stage}`,
          }))}
        />
      </span>
      {confirming !== null ? (
        <div className="grid min-w-0 gap-2" data-testid="assistant-stage-confirm">
          <span className="org-meta">{RAISE_TEXT[confirming]}</span>
          {view.stage==="watches"&&view.schedules&&<section aria-label="Scheduled work after promotion" className="grid gap-1 text-sm min-w-0">
            <strong>Scheduled work</strong>
            {view.schedules.work.length?<><p className="org-meta">{view.status==="inactive"?"Work stays paused until the assistant is active.":"Work is eligible at its next matching time, subject to access, runtime and budget."}</p><ul className="grid gap-2 list-none m-0 p-0">{view.schedules.work.map((row,index)=><li className="min-w-0 break-words" key={index}><strong>{row.brief}</strong><div className="org-meta">{scheduleDescription(row)}</div></li>)}</ul></>:<p className="org-meta">No work schedules configured.</p>}
          </section>}
          <div className="flex flex-wrap gap-2">
          <button type="button" data-testid="assistant-stage-confirm-yes" onClick={() => send(confirming)} className="ax-btn2 ax-btn2-strong">
            Switch to {confirming}
          </button>
          <button type="button" data-testid="assistant-stage-confirm-no" onClick={() => setConfirming(null)} className="ax-btn2">
            Keep {view.stage}
          </button>
          </div>
        </div>
      ) : null}
      {save.isError ? (
        <span role="alert" className="org-meta" data-testid="assistant-stage-error">
          {isConflict(save.error) ? "412: this assistant changed since the page was read (by you or someone else). Nothing was switched; the page shows the new state, try again." : editErrorText(save.error)}
        </span>
      ) : null}
    </div>
  );
}

/** Status (mockup 07 marker 3): Make inactive / Make active and Archive…, each one `state update --group status` with If-Match. */
function StatusActions({ view }: { view: AssistantPageView }) {
  const navigate = useNavigate();
  const save = useSaveSettings(view.id);
  const [archiving, setArchiving] = useState(false);
  const active = view.status === "active";
  const send = (status: "active" | "inactive" | "archived") =>
    save.mutate({ group: "status", rev: view.rev, change: { status } }, { onSuccess: () => (status === "archived" ? navigate("/org") : undefined) });
  return (
    <span className="inline-flex flex-col gap-1">
      <span className="inline-flex flex-wrap items-center gap-2">
        <span>{active ? "Active" : "Inactive: no wakes, grey on the chart"}</span>
        <button type="button" className="ax-btn2" disabled={save.isPending} data-testid={active ? "assistant-status-deactivate" : "assistant-status-activate"} onClick={() => send(active ? "inactive" : "active")}>
          {active ? "Make inactive" : "Make active"}
        </button>
        <button type="button" className="ax-btn2" disabled={save.isPending} data-testid="assistant-status-archive" onClick={() => setArchiving(true)}>
          Archive…
        </button>
      </span>
      {archiving ? (
        <span className="inline-flex flex-wrap items-center gap-2" data-testid="assistant-status-archive-confirm">
          <span className="org-meta">It leaves the org chart; its history stays and Restore is on the Org page.</span>
          <button
            type="button"
            data-testid="assistant-status-archive-yes"
            disabled={save.isPending}
            onClick={() => {
              setArchiving(false);
              send("archived");
            }}
            className="ax-btn2 ax-btn2-strong"
          >
            Archive it
          </button>
          <button type="button" data-testid="assistant-status-archive-no" onClick={() => setArchiving(false)} className="ax-btn2">
            Keep it
          </button>
        </span>
      ) : null}
      {save.isPending ? (
        <span role="status" className="org-meta" data-testid="assistant-status-pending">
          Saving…
        </span>
      ) : null}
      {save.isError ? (
        <span role="alert" className="org-meta" data-testid="assistant-status-error">
          {isConflict(save.error) ? "412: this assistant changed since the page was read (by you or someone else). Nothing was changed; the page shows the new state, try again." : editErrorText(save.error)}
        </span>
      ) : null}
    </span>
  );
}

const assistantSettingSections = [
  {id:"role", label:"Role and autonomy", icon:User},
  {id:"communication", label:"Communication", icon:MessagesSquare},
  {id:"files", label:"File access", icon:Folder},
  {id:"contexts", label:"Contexts", icon:BookOpen},
  {id:"schedule", label:"Schedule and output", icon:Clock},
  {id:"budget", label:"Models and budget", icon:Cpu},
  {id:"status", label:"Assistant status", icon:Pause},
  {id:"skill", label:"Skill details", icon:BookOpen},
] as const;

export function AssistantSettings({ view, communication, skillDetails }: { view: AssistantPageView; communication?: ReactNode; skillDetails?: ReactNode }) {
  const [editing, setEditing] = useState<SettingsGroup | "reporting" | null>(null);
  const watches = view.stage === "watches";
  const open = (group: SettingsGroup | "reporting") => () => setEditing(group);
  const [scheduleEditing,setScheduleEditing]=useState(false);
  const stage = view.stage[0].toUpperCase() + view.stage.slice(1);
  const budget = view.budgetUsd === null ? "No limit set" : view.budgetUsd === 0 ? "$0 · starts stopped" : `$${view.budgetUsd} per 7 days${view.budgetModel ? ` · ${view.budgetModel}` : ""}`;
  const phone = useWidthClass() === "compact";
  const [params] = useSearchParams();
  const {state}=useLocation();
  const sections = assistantSettingSections.filter(section => section.id !== "skill" || skillDetails);
  const chosen = sections.find(section => section.id === (params.get("setting") ?? (params.get("skill") === "improve" ? "skill" : null)));
  const selected = chosen ?? (!phone ? sections[0] : undefined);
  const models = useEffectiveAssistantModels(view.id, selected?.id === "budget");
  const effective = (id: string | null | undefined) => id === undefined ? "Checking model..." : id === null ? "Claude's default" : modelLabel(id);
  const destination = (id: string) => "?tab=settings&setting=" + id;
  return <div className="studio-settings-layout" data-testid="assistant-settings">
    {phone ? !selected && <NavList label="Assistant settings" items={sections.map(section=>({...section,to:destination(section.id),state,replace:true}))}/> :
      <SettingsSideNav sections={sections} activeId={selected?.id} destination={destination} state={state}/>}
    {selected && <div className="studio-settings-content">
      <div hidden={selected.id !== "role"}><Sheet title="Role and autonomy" testId="assistant-role-settings" bare>
        <SettingDisclosure icon={User} label="Autonomy" value={stage}>
          <StageSwitch view={view} /><AssistantApprovedRun view={view} />
        </SettingDisclosure>
        <SettingRow icon={GitBranch} label="Reports to" value={view.reportsTo?.name ?? "You"} edit="reports to" onEdit={open("reporting")} />
        <SettingRow icon={ShieldCheck} label="Approved by" value={watches ? "Nobody: it only watches" : view.approver?.name ?? "You"} edit="approved by" onEdit={open("approver")} />
        {!watches && view.approver && <SettingDisclosure icon={ShieldCheck} label="Approval trust" value="Decisions and recommendations"><AssistantTrust view={view} /></SettingDisclosure>}
        {view.manages.length > 0 && <div className="org-row studio-direct-reports"><strong>Reports to this assistant</strong><ul>{view.manages.map(person=><li key={person.id}>{person.name}</li>)}</ul></div>}
      </Sheet></div>
      <div hidden={selected.id !== "communication"}><Sheet title="Communication" testId="assistant-communication-settings" bare>{communication}</Sheet></div>
      <div hidden={selected.id !== "files"}><Sheet title="File access" testId="assistant-file-settings" bare>
        <SettingRow icon={Folder} label="Reads" value={rootsText(view.readRoots, "Only its own folder")} edit="reads" onEdit={open("roots")} />
        <SettingRow icon={Folder} label="Writes" value={rootsText(view.writeRoots, "Only its own folder")} edit="writes" onEdit={open("roots")} />
      </Sheet></div>
      {scheduleEditing&&<AssistantScheduleEditor view={view} onClose={()=>setScheduleEditing(false)}/>}
      {selected.id === "contexts" && <Sheet title="Contexts" testId="assistant-context-settings" bare><AssistantContextAssignments assistantId={view.id}/></Sheet>}
      <div hidden={selected.id !== "schedule"}><Sheet title="Schedule and output" testId="assistant-operation-settings" bare>
        <SettingRow icon={Clock} label="Observation and work schedules" value={view.schedules?`${view.schedules.observation.length} observation · ${view.schedules.work.length} work${view.stage==="watches"&&view.schedules.work.length?" (inactive)":""}`:"Separate custom schedules"} edit="schedules" onEdit={()=>setScheduleEditing(true)} />
        <SettingRow icon={Clock} label={view.schedules?"Existing trigger and output":"Schedule"} value={view.schedules?(view.wake.event?wakeText(view.wake):"Timing uses the separate schedules above"):wakeText(view.wake)} edit="wakes" editLabel="Edit when it runs" onEdit={open("wake-output")} />
        <SettingRow icon={Send} label="Delivers" value={view.output} edit="hands on" editLabel="Edit what it delivers" onEdit={open("wake-output")} />
      </Sheet></div>
      <div hidden={selected.id !== "budget"}><Sheet title="Models and budget" testId="assistant-budget-settings" bare>
        <SettingRow icon={Cpu} label="Assistant model" value={models.isError ? "Could not verify" : effective(models.data?.assistantModel)} edit="assistant model" onEdit={open("budget")} />
        <SettingRow icon={Cpu} label="Learning model" value={models.isError ? "Could not verify" : effective(models.data?.learningModel)} edit="learning model" onEdit={open("budget")} />
        {models.data?.legacy && <p className="org-meta">Learning assessment: {effective(models.data.assessmentModel)}. Existing settings are preserved until you choose a model.</p>}
        {models.isError && <button type="button" className="btn-outline btn-row-level" onClick={() => void models.refetch()}>Check models again</button>}
        {view.status === "active" && <Link className="assistant-summary-row" to={"/chat?assistant="+encodeURIComponent(view.id)}><ProfileRowContent icon={Cpu} title="Conversation model" description="Choose in chat" /></Link>}
        <SettingRow icon={Wallet} label="Weekly budget" value={budget} edit="budget" onEdit={open("budget")} />
      </Sheet></div>
      <div hidden={selected.id !== "status"}><Sheet title="Assistant status" testId="assistant-status-settings" bare>
        <SettingDisclosure icon={Pause} label="Pause or archive" value={view.status === "active" ? "Active" : "Inactive"}><StatusActions view={view} /></SettingDisclosure>
      </Sheet></div>
      <div hidden={selected.id !== "skill"}>{skillDetails}</div>
    </div>}
    {editing === "reporting" ? <ReportingLineDialog view={view} onClose={() => setEditing(null)} /> :
      editing !== null && <SettingsEditDialog key={editing} group={editing} view={view} onClose={() => setEditing(null)} />}
  </div>;
}
