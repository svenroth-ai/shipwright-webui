/*
 * AssistantSettings — the assistant page's Settings sheet (assistant-sessions
 * WU 14B, AS-9, mockup 07 markers 1-3): one row per wizard setting, read
 * from Leadwright's state file. Under "Approved by" an assistant approver
 * gets WU 6's "Trust its approvals" switch (`AssistantTrust`).
 *
 * WU 9B (AS-14): each row's Edit opens the same wizard step as a dialog
 * (`SettingsEditDialog`); "Wakes" and "Hands on" share one dialog, as they
 * share one Leadwright group (wake-output), and so do "Reads" and "Writes"
 * (roots). Status follows mockup 07 marker 3 instead of an Edit: inline
 * "Make inactive" / "Make active" and "Archive…" (asks once; an archived
 * assistant leaves the chart, so the page goes back to /org; Restore is on
 * the Org page). The stage is switched directly on its row: a click is one
 * `state update --group stage` with the page's rev as If-Match (raising the
 * stage asks once inline first), pending while the CLI runs; a lost race
 * says so and the page shows the new state.
 */

import { useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";

import type { AssistantPageView, AssistantWakeView } from "../../../lib/assistantApi";
import { editErrorText, isConflict } from "../../../lib/assistantEditApi";
import { EditButton, Sheet } from "./assistantBits";
import { AssistantApprovedRun } from "./AssistantApprovedRun";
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
  if (wake.schedule !== null) return `On a schedule (${wake.schedule})`;
  if (wake.event === "output_approved") return `When ${wake.from?.name ?? "another assistant"}'s output is approved`;
  if (wake.event !== null) return EVENT_TEXT[wake.event] ?? `On the event ${wake.event}`;
  return "not set";
}

function rootsText(roots: string[], none: string): string {
  return roots.length === 0 ? none : `${roots.join(", ")}, and its own folder`;
}

const STAGES = ["watches", "proposes", "acts"] as const;

function Row({ label, value, edit, onEdit, muted = false }: { label: string; value: ReactNode; edit?: string; onEdit?: () => void; muted?: boolean }) {
  return (
    <div className="logentry" data-testid="assistant-setting" data-setting={label}>
      <span className="w-[96px] shrink-0 text-[12px] text-[var(--muted)]">{label}</span>
      <span className={`min-w-0 flex-1 break-words text-[13px] ${muted ? "text-[var(--muted)]" : "text-[var(--ink)]"}`}>{value}</span>
      {edit !== undefined && onEdit !== undefined && <EditButton ariaLabel={`Edit ${edit}`} testId={`assistant-edit-${edit.replace(/\s+/g, "-")}`} onClick={onEdit} />}
    </div>
  );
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
    <span className="inline-flex flex-col gap-1">
      <span role="radiogroup" aria-label="Stage" aria-busy={save.isPending || undefined} className="inline-flex gap-1" data-testid="assistant-stage">
        {STAGES.map((stage) => {
          const on = stage === view.stage;
          return (
            <button
              type="button"
              role="radio"
              key={stage}
              aria-checked={on}
              aria-current={on ? "true" : undefined}
              disabled={save.isPending}
              data-testid={`assistant-stage-${stage}`}
              onClick={() => pick(stage)}
              className={`rounded-full px-2 py-0.5 text-[12px] pointer-coarse:min-h-[44px] ${on ? "bg-[var(--accent)] text-white" : "text-[var(--muted)] hover:bg-[var(--inset)]"}`}
            >
              {pending === stage ? `${stage}…` : stage}
            </button>
          );
        })}
      </span>
      {confirming !== null ? (
        <span className="inline-flex flex-wrap items-center gap-2 text-[12px]" data-testid="assistant-stage-confirm">
          <span>{RAISE_TEXT[confirming]}</span>
          <button type="button" data-testid="assistant-stage-confirm-yes" onClick={() => send(confirming)} className="rounded-[var(--radius-button,8px)] bg-[var(--accent)] px-2 py-0.5 text-white pointer-coarse:min-h-[44px]">
            Switch to {confirming}
          </button>
          <button type="button" data-testid="assistant-stage-confirm-no" onClick={() => setConfirming(null)} className="rounded-[var(--radius-button,8px)] border border-[var(--line)] px-2 py-0.5 pointer-coarse:min-h-[44px]">
            Keep {view.stage}
          </button>
        </span>
      ) : null}
      {save.isError ? (
        <span role="alert" className="text-[12px]" data-testid="assistant-stage-error">
          {isConflict(save.error) ? "412: this assistant changed since the page was read (by you or someone else). Nothing was switched; the page shows the new state, try again." : editErrorText(save.error)}
        </span>
      ) : null}
    </span>
  );
}

const ROW_BUTTON = "rounded-[var(--radius-button,8px)] border border-[var(--line)] px-2 py-0.5 text-[12px] text-[var(--ink)] hover:bg-[var(--inset)] disabled:opacity-60 pointer-coarse:min-h-[44px]";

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
        <button type="button" className={ROW_BUTTON} disabled={save.isPending} data-testid={active ? "assistant-status-deactivate" : "assistant-status-activate"} onClick={() => send(active ? "inactive" : "active")}>
          {active ? "Make inactive" : "Make active"}
        </button>
        <button type="button" className={ROW_BUTTON} disabled={save.isPending} data-testid="assistant-status-archive" onClick={() => setArchiving(true)}>
          Archive…
        </button>
      </span>
      {archiving ? (
        <span className="inline-flex flex-wrap items-center gap-2 text-[12px]" data-testid="assistant-status-archive-confirm">
          <span>It leaves the org chart; its history stays and Restore is on the Org page.</span>
          <button
            type="button"
            data-testid="assistant-status-archive-yes"
            disabled={save.isPending}
            onClick={() => {
              setArchiving(false);
              send("archived");
            }}
            className="rounded-[var(--radius-button,8px)] bg-[var(--accent)] px-2 py-0.5 text-white pointer-coarse:min-h-[44px]"
          >
            Archive it
          </button>
          <button type="button" data-testid="assistant-status-archive-no" onClick={() => setArchiving(false)} className={ROW_BUTTON}>
            Keep it
          </button>
        </span>
      ) : null}
      {save.isPending ? (
        <span role="status" className="text-[12px] text-[var(--muted)]" data-testid="assistant-status-pending">
          Saving…
        </span>
      ) : null}
      {save.isError ? (
        <span role="alert" className="text-[12px]" data-testid="assistant-status-error">
          {isConflict(save.error) ? "412: this assistant changed since the page was read (by you or someone else). Nothing was changed; the page shows the new state, try again." : editErrorText(save.error)}
        </span>
      ) : null}
    </span>
  );
}

export function AssistantSettings({ view }: { view: AssistantPageView }) {
  const [editing, setEditing] = useState<SettingsGroup | null>(null);
  const watches = view.stage === "watches";
  const open = (group: SettingsGroup) => () => setEditing(group);
  return (
    <Sheet title="Settings" caption="each Edit opens that wizard step" testId="assistant-settings">
      <Row label="Wakes" value={wakeText(view.wake)} edit="wakes" onEdit={open("wake-output")} />
      <Row label="Hands on" value={<b>{view.output}</b>} edit="hands on" onEdit={open("wake-output")} />
      <Row
        label="Approved by"
        value={
          watches ? (
            "Nobody: it only watches"
          ) : (
            <>
              {view.approver?.name ?? "You"}
              <AssistantTrust view={view} />
            </>
          )
        }
        muted={watches}
        edit="approved by"
        onEdit={open("approver")}
      />
      <Row
        label="Stage"
        value={
          <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
            <StageSwitch view={view} />
            <AssistantApprovedRun view={view} />
          </span>
        }
      />
      <Row label="Reads" value={rootsText(view.readRoots, "Only its own folder")} edit="reads" onEdit={open("roots")} />
      <Row label="Writes" value={rootsText(view.writeRoots, "Only its own folder")} edit="writes" onEdit={open("roots")} />
      <Row label="Budget" value={view.budgetUsd === null ? "No limit set" : `$${view.budgetUsd} per 7 days`} edit="budget" onEdit={open("budget")} />
      <Row label="Status" value={<StatusActions view={view} />} />
      {editing !== null && <SettingsEditDialog key={editing} group={editing} view={view} onClose={() => setEditing(null)} />}
    </Sheet>
  );
}
