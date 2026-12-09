/*
 * ReminderDetailDialog — the details a reminder / parked-triage row opens
 * (campaign reminders-webui, W3; side panel or bottom sheet, FR-01.38): chip and
 * title, the labelled fields (empty ones are left out), then the actions. EVERY text is untrusted and is
 * rendered through React as plain text, never as HTML or markdown; a very long
 * "Still open" scrolls inside its own box. The stored command is shown as
 * inert text (never a link, never run). Only an http(s) `url` link is a live
 * link (W1 already drops other schemes; this re-checks); file / campaign /
 * triage refs are local paths or ids and stay plain text.
 *
 * Mounted by ReminderCard as a SIBLING of the row: a portal bubbles React events
 * up the React tree, and the row's click would reopen it.
 */
import { Check, Clock, ExternalLink, Play } from "lucide-react";

import { DetailFrame } from "../../components/common/DetailFrame";
import type { ReminderLink } from "../../lib/remindersApi";
import { useDraft, useForgetDraftsWith } from "../../lib/useDraft";
import { capitalised, DetailFact, DetailHero } from "../../components/common/DetailParts";
import type { ReminderEntry, ReminderRowModel } from "./reminderModel";
import { ReminderSnoozePanel } from "../../components/reminders/ReminderSnoozePanel";
import type { ReminderUi } from "./useReminderActions";

function isHttp(ref: string): boolean {
  try {
    const p = new URL(ref).protocol;
    return p === "http:" || p === "https:";
  } catch {
    return false;
  }
}

function LinkLine({ link }: { link: ReminderLink }) {
  const label = link.label?.trim() || link.ref || "(link)";
  if (link.kind === "url" && link.ref && isHttp(link.ref)) {
    return (
      <a
        href={link.ref}
        target="_blank"
        rel="noopener noreferrer"
        title={link.ref}
        className="reminder-link underline [overflow-wrap:anywhere]"
      >
        {label}
      </a>
    );
  }
  // A file path, campaign slug or triage id: shown, never made clickable.
  return (
    <span className="[overflow-wrap:anywhere]">
      {label}
      {link.ref && link.ref !== label ? <span className="text-[var(--color-muted)]"> ({link.kind ?? "ref"}: {link.ref})</span> : null}
    </span>
  );
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  entry: ReminderEntry;
  model: ReminderRowModel;
  projectName: string;
  ui: ReminderUi | undefined;
}

export function ReminderDetailDialog({ open, onOpenChange, entry, model, projectName, ui }: Props) {
  const { item, key } = entry;
  const [snoozeOpen, setSnoozeOpen] = useDraft(`snooze-open:${key}`, false);
  // Another row, or the entry leaving the list, ends the details: Snooze opens closed next time.
  useForgetDraftsWith([`snooze-open:${key}`]);
  const busy = ui?.busyKeys.has(key) === true;
  const error = ui?.errors[key] ?? null;
  const parked = !model.canAct && model.filter === "parked";
  const close = () => {
    setSnoozeOpen(false);
    onOpenChange(false);
  };
  if (!open) return null;

  return (
    <DetailFrame
      heading={capitalised(model.chip.label.toLowerCase())}
      name={model.title}
      onClose={close}
      returnFocus={`inbox-row-title-${key}`}
      testId={`inbox-detail-${key}`}
    >
      <DetailHero icon={parked ? "parked" : "reminder"} chip={<span className={`inbox-dchip is-${model.chip.tone}`}>{model.chip.label}</span>} title={model.title} />

      <dl className="detail-facts">
        <DetailFact label="Project" testId={`inbox-task-context-pill-${key}`}>
          {projectName}
        </DetailFact>
        {model.idText && (
          <DetailFact label="Id">
            <code>{model.idText}</code>
          </DetailFact>
        )}
        <DetailFact label={model.dayLabel} testId={`reminder-day-${key}`}>
          {model.dayValue}
        </DetailFact>
        {item.why && (
          <DetailFact label="Why" testId={`reminder-why-${key}`}>
            <div className="inbox-long-text">{item.why}</div>
          </DetailFact>
        )}
        {item.decided && (
          <DetailFact label="Decided" testId={`reminder-decided-${key}`}>
            <div className="inbox-long-text">{item.decided}</div>
          </DetailFact>
        )}
        {item.open && (
          <DetailFact label="Still open" testId={`reminder-open-${key}`}>
            <div className="inbox-open-box">{item.open}</div>
          </DetailFact>
        )}
        {item.command && (
          <DetailFact label="Command" testId={`reminder-command-${key}`}>
            <code className="reminder-command">{item.command}</code>
          </DetailFact>
        )}
        {item.links.length > 0 && (
          <DetailFact label="Links" testId={`reminder-links-${key}`}>
            <div className="flex flex-col gap-1">
              {item.links.map((l, i) => (
                <LinkLine key={i} link={l} />
              ))}
            </div>
          </DetailFact>
        )}
      </dl>

      {parked && <p className="detail-muted">Fix now, Dismiss and Snooze for a parked item are done in Triage itself: one place to act on it.</p>}

      {snoozeOpen && model.canAct && (
        <div className="detail-snooze">
          <ReminderSnoozePanel
            testIdBase={`reminder-dialog-${key}`}
            draftKey={`snooze-day:${key}`}
            pending={busy}
            error={error}
            onSnooze={(day) => void ui?.snooze(entry, day).then((ok) => ok && close())}
          />
        </div>
      )}
      {error && !snoozeOpen && (
        <p role="alert" className="detail-error" data-testid={`reminder-error-${key}`}>
          {error}
        </p>
      )}

      {ui && (
        <div className="detail-foot">
          {model.canStart && (
            <button
              type="button"
              className="btn-primary"
              onClick={() => {
                close();
                ui.startTask(entry);
              }}
              data-testid={`reminder-dialog-start-${key}`}
            >
              <Play size={14} aria-hidden="true" /> Start task
            </button>
          )}
          {model.canAct && (
            <>
              <button
                type="button"
                className={model.canStart ? "ax-btn2" : "btn-primary"}
                disabled={busy}
                onClick={() => void ui.done(entry).then((ok) => ok && close())}
                data-testid={`reminder-dialog-done-${key}`}
              >
                <Check size={14} aria-hidden="true" /> Done
              </button>
              <button
                type="button"
                className="ax-btn2"
                aria-expanded={snoozeOpen}
                disabled={busy}
                onClick={() => setSnoozeOpen(!snoozeOpen)}
                data-testid={`reminder-dialog-snooze-${key}`}
              >
                <Clock size={14} aria-hidden="true" /> Snooze {snoozeOpen ? "▴" : "▾"}
              </button>
            </>
          )}
          {parked && (
            <button
              type="button"
              className="btn-primary"
              onClick={() => {
                close();
                ui.openTriage(entry);
              }}
              data-testid={`reminder-dialog-open-triage-${key}`}
            >
              <ExternalLink size={14} aria-hidden="true" /> Open in Triage
            </button>
          )}
        </div>
      )}
    </DetailFrame>
  );
}
