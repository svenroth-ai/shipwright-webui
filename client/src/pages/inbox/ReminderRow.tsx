/*
 * ReminderRow — one due reminder or expired parked-triage entry as an Inbox row
 * (campaign reminders-webui, W3; FR-01.38). Chip and title; the due text and the
 * copyable id. Actions: a reminder with a stored command offers "Start task"
 * (the command is NEVER run or parsed — see useReminderActions), every reminder
 * offers Done and Snooze; a parked triage entry offers only "Open in Triage"
 * (Fix now / Dismiss / Snooze happen there, in one place). With a mouse, Snooze
 * is a popover at its button; from the three dots or a swipe it is a sheet or
 * dialog. The title and every other text are untrusted and render as plain text.
 */
import { useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import * as Popover from "@radix-ui/react-popover";
import { Check, ChevronDown, Clock, ExternalLink, Play } from "lucide-react";

import { TriageIdCopy } from "../../components/triage/TriageIdCopy";
import { MENU_CONTENT } from "../../components/triage/triageMenuStyles";
import { FormDialog } from "../../components/common/FormDialog";
import type { RowAction } from "../../components/common/RowMoreMenu";
import type { ReminderRowModel, ReminderEntry } from "./reminderModel";
import { ReminderSnoozePanel } from "../../components/reminders/ReminderSnoozePanel";
import { RowCard } from "../../components/common/RowCard";
import type { ReminderUi } from "./useReminderActions";

interface Props {
  entry: ReminderEntry;
  model: ReminderRowModel;
  ui: ReminderUi | undefined;
  selected?: boolean;
  onOpen: () => void;
}

export function ReminderRow({ entry, model, ui, selected = false, onOpen }: Props) {
  const { key } = entry;
  const [snoozeOpen, setSnoozeOpen] = useState(false);
  const [snoozeDialog, setSnoozeDialog] = useState(false);
  const busy = ui?.busyKeys.has(key) === true;
  const error = ui?.errors[key] ?? null;
  const parked = !model.canAct && model.filter === "parked";

  const actions: RowAction[] = [];
  if (ui && model.canStart) actions.push({ id: "start", label: "Start task", icon: <Play size={18} />, onSelect: () => ui.startTask(entry) });
  if (ui && model.canAct) {
    actions.push(
      { id: "done", label: "Done", icon: <Check size={18} />, tone: "strong", disabled: busy, onSelect: () => void ui.done(entry) },
      {
        id: "snooze",
        label: "Snooze",
        icon: <Clock size={18} />,
        tone: "warn",
        disabled: busy,
        onSelect: () => {
          ui.clearError(key);
          setSnoozeDialog(true);
        },
      },
    );
  }
  if (ui && parked) actions.push({ id: "open-triage", label: "Open in Triage", icon: <ExternalLink size={18} />, tone: "strong", onSelect: () => ui.openTriage(entry) });

  const zone = ui && (
    <>
      {model.canStart && (
        <button type="button" className="inbox-row-btn is-primary" onClick={() => ui.startTask(entry)} data-testid={`reminder-start-${key}`}>
          <Play size={13} aria-hidden="true" />
          Start task
        </button>
      )}
      {model.canAct && (
        <>
          <button
            type="button"
            className={model.canStart ? "inbox-row-btn" : "inbox-row-btn is-primary"}
            disabled={busy}
            onClick={() => void ui.done(entry)}
            data-testid={`reminder-done-${key}`}
          >
            Done
          </button>
          <Popover.Root open={snoozeOpen} onOpenChange={(o) => { if (o) ui.clearError(key); setSnoozeOpen(o); }}>
            <Popover.Trigger asChild>
              <button type="button" className="inbox-row-btn" disabled={busy} aria-haspopup="dialog" data-testid={`reminder-snooze-${key}`}>
                Snooze
                <ChevronDown size={12} aria-hidden="true" />
              </button>
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Content
                align="end"
                sideOffset={6}
                collisionPadding={8}
                onClick={(e) => e.stopPropagation()}
                data-testid={`reminder-snooze-popover-${key}`}
                className={`${MENU_CONTENT} z-[70] w-[min(33rem,92vw)] p-3`}
              >
                <ReminderSnoozePanel
                  testIdBase={`reminder-row-${key}`}
                  draftKey={`snooze-day:${key}`}
                  pending={busy}
                  error={error}
                  onSnooze={(day) => void ui.snooze(entry, day).then((ok) => ok && setSnoozeOpen(false))}
                />
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>
        </>
      )}
      {parked && (
        <button type="button" className="inbox-row-btn is-primary" onClick={() => ui.openTriage(entry)} data-testid={`reminder-open-triage-${key}`}>
          Open in Triage
        </button>
      )}
    </>
  );

  return (
    <>
      <RowCard
        idPrefix="inbox-row"
        rowKey={key}
        testId={`inbox-card-${key}`}
        className="inbox-row is-rem"
        selected={selected}
        onOpen={onOpen}
        menuLabel={`Actions for ${model.title}`}
        actions={actions}
        leading={parked ? ["open-triage"] : ["done"]}
        zone={zone}
        main={
          <div className="rowc-head">
            <span className={`inbox-chip is-${model.chip.tone}`} data-testid={`inbox-chip-${key}`}>
              {model.chip.label}
            </span>
            <h3 className="rowc-title">
              <button type="button" onClick={onOpen} data-nav-item data-testid={`inbox-row-title-${key}`} className="inbox-row-title">
                <span className="inbox-row-clamp">{model.title}</span>
              </button>
            </h3>
          </div>
        }
        meta={
          <>
            <span className="inbox-row-due" data-testid={`inbox-row-due-${key}`}>
              {model.dueText}
            </span>
            {model.idText && <TriageIdCopy id={model.idText} testIdBase={`inbox-row-${key}`} title={model.idText} label={`Copy ${model.idText}`} />}
          </>
        }
        foot={
          error && !snoozeOpen && !snoozeDialog ? (
            <p role="alert" className="inbox-row-error" data-testid={`inbox-row-error-${key}`}>
              {error}
            </p>
          ) : null
        }
      />
      {ui && snoozeDialog && (
        <FormDialog
          open
          onOpenChange={setSnoozeDialog}
          testId={`reminder-snooze-dialog-${key}`}
          title="Snooze"
          subtitle="The reminder comes back on that day."
          className="kbd-dialog fixed left-1/2 top-1/2 z-50 max-w-[min(95vw,var(--safe-w))] -translate-x-1/2 -translate-y-1/2 rounded-[var(--radius-card)] bg-[var(--surface-form,#edeae7)] p-5 shadow-[var(--shadow-modal,0_20px_60px_rgba(0,0,0,0.28))]"
          header={<Dialog.Title className="mb-3 text-[16px] font-bold text-[var(--ink,#1c1917)]">Snooze</Dialog.Title>}
        >
          <div className="snooze-sheet" onClick={(e) => e.stopPropagation()}>
            <ReminderSnoozePanel
              testIdBase={`reminder-row-${key}`}
              draftKey={`snooze-day:${key}`}
              pending={busy}
              error={error}
              onSnooze={(day) => void ui.snooze(entry, day).then((ok) => ok && setSnoozeDialog(false))}
            />
          </div>
        </FormDialog>
      )}
    </>
  );
}
