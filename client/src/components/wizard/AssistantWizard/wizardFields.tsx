/*
 * wizardFields — the fields of the new-assistant wizard's steps 4 and 5, as
 * pieces both the wizard (WU 9A) and the assistant page's Edit dialogs (WU
 * 9B, AS-14: "every setting has an Edit that opens the same wizard step")
 * render. Each takes the wizard's answers and a patch setter, so a dialog
 * keeps its own copy of the answers and the wizard keeps its reducer.
 */
import { useState } from "react";
import { AssistantFormGroup } from "../../org/assistant/AssistantFormGroup";
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { useProjects } from "../../../hooks/useProjects";
import { useAssistantModelCatalogue, useEffectiveAssistantModels } from "../../../hooks/useAssistantModelCatalogue";
import { useSettings } from "../../../hooks/useSettings";
import { modelLabel } from "../../../lib/chatModelNames";
import { WrappedSelect } from "../../common/WrappedSelect";
import { SegmentedControl } from "../../common/SegmentedControl";

import { checkReadFolder, wizardErrorText, type WakeOptionsView } from "../../../lib/assistantWizardApi";
import { modelBudgetBlocker, isAbsolutePath, pathLines, SCHEDULE_OPTIONS, type AssistantWizardAnswers, type Stage } from "./assistantWizardState";

type Set = (patch: Partial<AssistantWizardAnswers>) => void;

const STAGES: Stage[] = ["watches", "proposes", "acts"];
/** The schedule key of a cron the four presets do not cover (an Edit keeps it unless the operator picks another). */
export const CURRENT_SCHEDULE_KEY = "current";

const eventKey = (type: string, from: string | null) => `${type}|${from ?? ""}`;

/** Wakes: exactly one of a schedule or an event from Leadwright's picker. */
export function WakeFields({
  answers,
  set,
  options,
  currentCron,
  wrapSelectedLabels,
}: {
  answers: AssistantWizardAnswers;
  set: Set;
  options: UseQueryResult<WakeOptionsView>;
  /** An Edit's cron that is none of the presets: offered as "Keep the current schedule". */
  currentCron?: string | null;
  wrapSelectedLabels?: boolean;
}) {
  const selectedEvent = answers.wakeEvent ? eventKey(answers.wakeEvent.type, answers.wakeEvent.from) : "";
  const picked = answers.wakeEvent;
  const pickedOption = options.data?.options.find((o) => eventKey(o.type, o.from) === selectedEvent);
  const pickedListed = picked === null || pickedOption !== undefined;
  const eventLabel = pickedOption ? `${pickedOption.label}${pickedOption.sourceStatus === "inactive" ? " (wakes on an inactive assistant)" : ""}` : picked?.label;
  const keepLabel = currentCron ? `Keep the current schedule (${currentCron})` : undefined;
  return (
    <AssistantFormGroup className="aw-fs" title="When it runs">
      <label className="aw-row">
        <input type="radio" name="aw-wake" data-testid="assistant-wizard-wake-schedule" checked={answers.wakeKind === "schedule"} onChange={() => set({ wakeKind: "schedule" })} />
        <span>On a schedule</span>
        <WrappedSelect
          wrap={wrapSelectedLabels ?? false}
          selectedLabel={wrapSelectedLabels && answers.scheduleKey === CURRENT_SCHEDULE_KEY ? keepLabel : undefined}
          aria-label="Schedule"
          data-testid="assistant-wizard-schedule"
          disabled={answers.wakeKind !== "schedule"}
          value={answers.scheduleKey}
          onChange={(e) => set({ scheduleKey: e.target.value })}
        >
          {currentCron ? <option value={CURRENT_SCHEDULE_KEY}>{keepLabel}</option> : null}
          {SCHEDULE_OPTIONS.map((s) => (
            <option key={s.key} value={s.key}>
              {s.label}
            </option>
          ))}
        </WrappedSelect>
      </label>
      <label className="aw-row">
        <input type="radio" name="aw-wake" data-testid="assistant-wizard-wake-event" checked={answers.wakeKind === "event"} onChange={() => set({ wakeKind: "event" })} />
        <span>When something happens</span>
        <WrappedSelect
          wrap={wrapSelectedLabels ?? false}
          selectedLabel={wrapSelectedLabels ? eventLabel : undefined}
          aria-label="Event"
          data-testid="assistant-wizard-event"
          disabled={answers.wakeKind !== "event" || !options.data}
          value={selectedEvent}
          onChange={(e) => {
            const o = options.data?.options.find((x) => eventKey(x.type, x.from) === e.target.value);
            set({ wakeEvent: o ? { type: o.type, from: o.from, label: o.label } : null });
          }}
        >
          <option value="">Pick an event</option>
          {/* An Edit's current event that the picker no longer offers stays visible until another is picked. */}
          {!pickedListed && picked ? <option value={selectedEvent}>{picked.label}</option> : null}
          {options.data?.options.map((o) => (
            <option key={eventKey(o.type, o.from)} value={eventKey(o.type, o.from)}>
              {o.label}
              {o.sourceStatus === "inactive" ? " (wakes on an inactive assistant)" : ""}
            </option>
          ))}
        </WrappedSelect>
      </label>
      {options.isPending ? (
        <p className="aw-pending" role="status" data-testid="assistant-wizard-wake-pending">
          Asking Leadwright which events it can wake on…
        </p>
      ) : null}
      {options.isError ? (
        <p className="aw-error" role="alert" data-testid="assistant-wizard-wake-error">
          {wizardErrorText(options.error)} A schedule still works.
        </p>
      ) : null}
    </AssistantFormGroup>
  );
}

/** Hands on: the one output it declares. */
export function OutputField({ answers, set }: { answers: AssistantWizardAnswers; set: Set }) {
  return (
    <>
      <label className="aw-label" htmlFor="assistant-wizard-output">
        Output name
      </label>
      <input
        id="assistant-wizard-output"
        className="wz-input wz-line"
        data-testid="assistant-wizard-output"
        placeholder="content plan"
        value={answers.outputName}
        onChange={(e) => set({ outputName: e.target.value })}
      />
    </>
  );
}

export function StageField({ answers, set }: { answers: AssistantWizardAnswers; set: Set }) {
  return (
    <div className="aw-row">
      <span className="aw-label">Stage</span>
      <SegmentedControl
        manual
        label="Stage"
        value={answers.stage}
        onChange={(stage) => set({ stage })}
        options={STAGES.map((s) => ({ value: s, label: s, testId: `assistant-wizard-stage-${s}` }))}
      />
    </div>
  );
}

/** Approved by: you, or the assistant above it; greyed in watches (nobody approves there). */
export function ApproverField({ answers, set, superiorName }: { answers: AssistantWizardAnswers; set: Set; superiorName?: string | null }) {
  const watches = answers.stage === "watches";
  const superiorLabel = superiorName ? `${superiorName}, the assistant above it` : "The assistant above it";
  const wrappedValue = superiorName && answers.approver === "superior" ? superiorLabel : null;
  return (
    <label className="aw-row">
      <span className="aw-label">Approved by</span>
      <WrappedSelect
        wrap={Boolean(superiorName)}
        selectedLabel={wrappedValue ?? undefined}
        aria-label="Approved by"
        data-testid="assistant-wizard-approver"
        disabled={watches}
        aria-disabled={watches}
        value={answers.approver}
        onChange={(e) => set({ approver: e.target.value === "superior" ? "superior" : "you" })}
      >
        <option value="you">You</option>
        {superiorName !== null ? <option value="superior">{superiorLabel}</option> : null}
      </WrappedSelect>
      <span className="aw-muted">never itself</span>
    </label>
  );
}

function ReadFolderRow({ folder, name, checked, toggle, remove }: {
  folder: string; name?: string | undefined; checked: boolean; toggle: (checked: boolean) => void; remove: () => void;
}) {
  const result = useQuery({ queryKey: ["org-read-folder-check", folder], queryFn: () => checkReadFolder(folder), retry: false });
  const access = result.data?.access;
  return <li className="org-form min-w-0">
    <p className="break-all">{name ?? folder}</p>
    {name && <p className="org-meta break-all">{folder}</p>}
    {access === "protected" && <label className="org-choice sw-switch-row">
      <input type="checkbox" className="sw-switch" checked={checked} onChange={(event) => toggle(event.target.checked)} />
      <span>Allow this exact folder inside a protected cloud folder</span>
    </label>}
    {access === "protected" && !checked && <p className="org-meta">Confirm access to save this protected folder, or remove it.</p>}
    {access === "blocked" && <p role="status">Choose a specific folder below the protected root. Its path must be available without links or junctions.</p>}
    {result.isPending && <p className="org-meta" role="status">Checking folder protection…</p>}
    {(result.isError || access === "unknown") && <button type="button" className="btn-outline btn-row-level"
      onClick={() => void result.refetch()}>Check folder protection again</button>}
    <div className="org-actions">
      <button type="button" className="btn-outline btn-row-level" aria-label={`Remove read folder ${folder}`} onClick={remove}>Remove</button>
    </div>
  </li>;
}

/** External read folders are granted individually. Existing write access is edited separately. */
export function RootsFields({ answers, set, readOnly = false }: { answers: AssistantWizardAnswers; set: Set; readOnly?: boolean }) {
  const [draft, setDraft] = useState("");
  const projects = useProjects();
  const folders = pathLines(answers.readRoots);
  const registered = (Array.isArray(projects.data) ? projects.data : []).filter((project) =>
    !project.synthesized && isAbsolutePath(project.path));
  const add = (folder: string) => {
    if (!isAbsolutePath(folder) || folders.includes(folder)) return;
    set({ readRoots: [...folders, folder].join("\n") });
    setDraft("");
  };
  return (
    <>
      <AssistantFormGroup className="org-fieldset min-w-0" data-testid="assistant-read-folders" title="Allowed read folders">
        <p className="org-muted">{readOnly ? "Add the folders your watcher may read."
          : "Choose each external folder this assistant may read. With no folders, it has no external read access from this list. Selecting a source later grants no folders."}</p>
        <ul className="grid min-w-0 gap-2">
          {folders.map((folder) => <ReadFolderRow key={folder} folder={folder}
            name={registered.find((project) => project.path === folder)?.name}
            checked={answers.protectedReadRoots.includes(folder)}
            toggle={(checked) => set({ protectedReadRoots: checked ? [...answers.protectedReadRoots, folder] :
              answers.protectedReadRoots.filter((root) => root !== folder) })}
            remove={() => set({ readRoots: folders.filter((root) => root !== folder).join("\n"),
              protectedReadRoots: answers.protectedReadRoots.filter((root) => root !== folder) })} />)}
        </ul>
        {registered.length > 0 && <label className="org-field">Choose a registered project
          <WrappedSelect className="org-control" value="" onChange={(event) => add(event.target.value)}>
            <option value="">Choose project</option>
            {registered.filter((project) => !folders.includes(project.path)).map((project) =>
              <option key={project.id} value={project.path}>{registered.some((other) => other.id !== project.id && other.name === project.name)
                ? `${project.name} (${project.path})` : project.name}</option>)}
          </WrappedSelect>
        </label>}
        <label className="org-field" htmlFor="assistant-wizard-read-roots">Add a folder by its full path</label>
        <div className="org-actions">
          <input id="assistant-wizard-read-roots" className="org-control min-w-0 flex-1"
            data-testid="assistant-wizard-read-roots" value={draft} onChange={(event) => setDraft(event.target.value)} />
          <button type="button" className="btn-outline btn-row-level" disabled={!isAbsolutePath(draft.trim()) || folders.includes(draft.trim())}
            onClick={() => add(draft.trim())}>Add folder</button>
        </div>
        {folders.some((folder) => answers.protectedReadRoots.includes(folder)) &&
          <p className="org-meta">For observation, approve the exact project or worktree folder.{!readOnly && " Acts can observe approved sources but cannot directly read their synced files."}</p>}
      </AssistantFormGroup>
      {!readOnly && <><label className="aw-label" htmlFor="assistant-wizard-write-roots">
        May write (one absolute folder per line)
      </label>
      <textarea
        id="assistant-wizard-write-roots"
        className="wz-input aw-small"
        data-testid="assistant-wizard-write-roots"
        value={answers.writeRoots}
        onChange={(e) => set({ writeRoots: e.target.value })}
      /></>}
    </>
  );
}

export function BudgetField({ answers, set, assistantId }: { answers: AssistantWizardAnswers; set: Set; assistantId?: string }) {
  const catalogue = useAssistantModelCatalogue();
  const effective = useEffectiveAssistantModels(assistantId);
  const settings = useSettings().data;
  const models = catalogue.data?.models ?? [];
  const learning = answers.learningModel ?? "legacy";
  const dormant = learning === "legacy" && effective.data?.legacy && effective.data.assistantModel === null;
  const selected = dormant ? "" : answers.budgetModel;
  const assistantLabel = selected ? modelLabel(selected) : settings?.defaultModel ? modelLabel(settings.defaultModel) : "Claude's default";
  const inheritedLearning = settings?.defaultLearningModel ? modelLabel(settings.defaultLearningModel) : assistantLabel;
  const options = (value: string) => <>
    {models.map((model) => <option key={model} value={model}>{modelLabel(model)}{catalogue.data?.pricedModels.includes(model) ? "" : " (price unverified)"}</option>)}
    {value && value !== "legacy" && value !== "inherit" && value !== "assistant" && !models.includes(value) &&
      <option value={value}>{modelLabel(value)} (saved)</option>}
  </>;
  const unavailable = catalogue.isPending || catalogue.isError;
  const unverified = learning !== "legacy" && catalogue.data ? modelBudgetBlocker(answers, settings, catalogue.data.pricedModels) : undefined;
  return (
    <>
      <label className="aw-label" htmlFor="assistant-budget-model">Assistant model</label>
      <WrappedSelect wrap={false} id="assistant-budget-model" className="sw-select wz-input wz-line"
        value={selected} disabled={unavailable} onChange={(event) => set({ budgetModel: event.target.value, learningModel: answers.learningModel ?? "inherit" })}>
        <option value="">Use default ({settings?.defaultModel ? modelLabel(settings.defaultModel) : "Claude's default"})</option>
        {options(selected)}
      </WrappedSelect>
      <p className="org-meta">Used for chat and work. A conversation can choose its own model.{effective.data?.legacy && !answers.learningModel ? ` Current work: ${effective.data.assistantModel ? modelLabel(effective.data.assistantModel) : "Claude's default"}.` : ""}</p>
      <label className="aw-label" htmlFor="assistant-learning-model">Learning model</label>
      <WrappedSelect wrap={false} id="assistant-learning-model" className="sw-select wz-input wz-line"
        value={learning} disabled={unavailable || (learning === "legacy" && !effective.data)} onChange={(event) => set({ learningModel: event.target.value, ...(dormant ? { budgetModel: "" } : {}) })}>
        {learning === "legacy" && <option value="legacy">Keep existing learning behaviour</option>}
        <option value="inherit">Use default ({inheritedLearning})</option>
        <option value="assistant">Same as assistant ({assistantLabel})</option>
        {options(learning)}
      </WrappedSelect>
      {effective.data?.legacy && !answers.learningModel && <p className="org-meta">Current observation: {effective.data.learningModel ? modelLabel(effective.data.learningModel) : "Claude's default"}. Learning assessment: {effective.data.assessmentModel ? modelLabel(effective.data.assessmentModel) : "Claude's default"}.</p>}
      {catalogue.isError && <p role="status" className="org-meta">Model choices unavailable. <button type="button" className="btn-outline btn-row-level" onClick={() => void catalogue.refetch()}>Retry</button></p>}
      <label className="aw-label" htmlFor="assistant-wizard-budget">Weekly budget in USD (empty for no cap, 0 to stop starts)</label>
      <input id="assistant-wizard-budget" className="wz-input wz-line" data-testid="assistant-wizard-budget" inputMode="decimal"
        value={answers.budgetUsd} onChange={(event) => set({ budgetUsd: event.target.value })} />
      {unverified && <p role="status" className="org-meta">{unverified}</p>}
      <p className="org-meta mt-2">One rolling budget covers both models, using API list-price equivalents. This is not your subscription bill. Costs can continue during a running session.</p>
    </>
  );
}
