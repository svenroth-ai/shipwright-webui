/*
 * The purple assistant pill (AS-3, campaign assistant-sessions unit 1).
 *
 * `AssistantPill` is the one shared look for "an assistant produced this":
 * robot glyph + the assistant's name on a solid purple ground. Two tones —
 * `light` for white cards, `dark` for dark glass surfaces (the Inbox) — both
 * AA-checked in tokens.contrast.test.ts.
 *
 * `TaskCardAssistantPill` is the board card's "whose session" chip. It replaces
 * the nameless bot glyph (LeadOriginGlyph, FR-04.11) and the grey claim chip
 * (ClaimChip, FR-04.22) with ONE chip, as the approved mockup 03-board shows;
 * the claim's "since when" stays visible while an assistant holds the task, so
 * FR-04.22's who-and-since promise is kept. No chip = the operator's own task.
 *
 * Never gated on org-chart presence: it reports data the task already carries.
 * The org chart only upgrades the id to a display name when it is loaded.
 *
 * WU 4A2: when the assistant's session was interrupted (its process is gone
 * before the task was done: terminal closed, idle reaper, WebUI restart), an
 * "interrupted" chip follows the pill. The WebUI never starts it again by
 * itself; the inbox carries the same notice.
 *
 * FR-01.82: a work session sitting on a permission or trust prompt reads
 * "Waiting for you".
 */
import { Bot } from "lucide-react";

import { useOrgChart } from "../../hooks/useOrgChart";
import type { ExternalTask } from "../../lib/externalApi";
import { assistantDisplayName, assistantOwner, type AssistantOwner } from "../../lib/assistantOwner";
import { isSessionInterrupted } from "../../lib/assistantSession";
import { formatRelativeTime } from "../../lib/formatTime";
import { workSessionWaiting } from "../../lib/workSession";

const TONE_CLASS = {
  light: "border-[var(--assistant-line)] bg-[var(--assistant-tint)] text-[var(--assistant)]",
  dark: "border-[var(--assistant-dark-line)] bg-[var(--assistant-dark)] text-[var(--assistant-on-dark)]",
} as const;

interface PillProps {
  name: string;
  /** Full accessible name; the visible text is only the name (+ `suffix`). */
  label: string;
  tone?: keyof typeof TONE_CLASS;
  suffix?: string | null;
  testId?: string;
  suffixTestId?: string;
}

/** `role="img"` + `aria-label` (as the glyph it replaces had, code-review
 *  finding of FR-04.11): the pill is the SOLE signal of whose task this is, so
 *  it must reach assistive tech as one named thing, never as a bare name. */
export function AssistantPill({ name, label, tone = "light", suffix, testId, suffixTestId }: PillProps) {
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      data-testid={testId}
      data-tone={tone}
      className={
        "inline-flex max-w-full items-center gap-1 rounded-[10px] border px-2 py-[1px] text-[12px] font-semibold " +
        TONE_CLASS[tone]
      }
    >
      <Bot size={11} aria-hidden="true" className="shrink-0" />
      <span className="max-w-[130px] truncate">{name}</span>
      {suffix && (
        <span data-testid={suffixTestId} className="whitespace-nowrap font-medium">
          · {suffix}
        </span>
      )}
    </span>
  );
}

function sinceText(claimedAt: string | null): string | null {
  if (!claimedAt || !Number.isFinite(Date.parse(claimedAt))) return null;
  return formatRelativeTime(claimedAt);
}

function OwnedTaskPill({ taskId, owner }: { taskId: string; owner: AssistantOwner }) {
  // Shared cached query (the board's org-presence gate reads the same key) —
  // no extra request per card. Loading or a missing chart: the id is shown.
  const leads = useOrgChart().data?.leads;
  const name = assistantDisplayName(owner.id, leads);
  const since = sinceText(owner.claimedAt);
  let label = `Assistant: ${name}`;
  // A live claim is announced even when its time is missing or unparseable.
  if(owner.source === "assignment") label += ", assigned";
  if (owner.source === "claim") label += since ? `, claimed ${since}` : ", claimed";
  if (owner.createdBy) label += `, created by ${assistantDisplayName(owner.createdBy, leads)}`;
  return (
    <AssistantPill
      name={name}
      label={label}
      suffix={owner.source==="assignment"?"assigned":since}
      testId={`task-card-assistant-${taskId}`}
      suffixTestId={`task-card-assistant-since-${taskId}`}
    />
  );
}

function InterruptedChip({ taskId }: { taskId: string }) {
  return (
    <span
      data-testid={`task-card-session-interrupted-${taskId}`}
      title="The assistant's session stopped before the task was done. It is not started again by itself."
      className="inline-flex items-center rounded-[10px] border border-[var(--assistant-line)] px-2 py-[1px] text-[12px] font-semibold text-[var(--assistant)]"
    >
      interrupted
    </span>
  );
}

function WaitingChip({ taskId }: { taskId: string }) {
  return (
    <span
      data-testid={`task-card-session-waiting-${taskId}`}
      title="The session an assistant started waits on a prompt in its terminal."
      className="inline-flex items-center rounded-[10px] border border-[var(--assistant-line)] bg-[var(--assistant-tint)] px-2 py-[1px] text-[12px] font-semibold text-[var(--assistant)]"
    >
      Waiting for you
    </span>
  );
}

export function TaskCardAssistantPill({ task }: { task: ExternalTask }) {
  const owner = assistantOwner(task);
  const interrupted = isSessionInterrupted(task);
  const waiting = workSessionWaiting(task) && <WaitingChip taskId={task.taskId} />;
  if (!owner) return <>{interrupted && <InterruptedChip taskId={task.taskId} />}{waiting}</>;
  return (
    <>
      {waiting}
      <OwnedTaskPill taskId={task.taskId} owner={owner} />
      {interrupted && <InterruptedChip taskId={task.taskId} />}
    </>
  );
}
