/*
 * InboxLateSources - the Inbox parts fed by Leadwright (fold reminders, "Your assistants"), which can take
 * seconds to answer. In the "top" slot they sit where they always did; in the "below" slot they come after the
 * rows, so a late answer never pushes a row down (FR-01.64). Warnings of the local sources (reminder problems,
 * failed mail) are NOT here: those answer fast, the skeleton waits for them, and they stay on top.
 */
import { FoldReminders } from "./FoldReminders";
import { AssistantItems } from "./AssistantItems";
import type { LateSlot } from "./useLateSlot";
import type { LearningFoldReminderView } from "../../lib/learningsApi";
import type { AssistantItemView } from "../../lib/itemsApi";

interface Props {
  /** Where this instance is rendered; it shows only when the page's slot is the same. */
  at: LateSlot;
  slot: LateSlot;
  part: "folds" | "items" | "all";
  folds: { reminders: LearningFoldReminderView[]; error: unknown };
  items: AssistantItemView[];
  itemsError: unknown;
  collapsed: boolean;
  onToggle: () => void;
  /** Nothing else is on the page and the answer is still out: say so instead of leaving the body blank. */
  checking?: boolean;
}

export function InboxLateSources({ at, slot, part, folds, items, itemsError, collapsed, onToggle, checking }: Props) {
  if (at !== slot) return null;
  return (
    <>
      {part !== "items" && <FoldReminders reminders={folds.reminders} error={folds.error} />}
      {part !== "folds" && <AssistantItems items={items} error={itemsError} isCollapsed={collapsed} onToggle={onToggle} />}
      {checking && (
        <div className="inbox-card inbox-empty-card flex !max-w-[600px] flex-col items-start p-6 text-left" role="status" data-testid="inbox-late-checking">
          <p className="m-0 text-sm" style={{ color: "var(--color-muted)" }}>
            Checking your assistants…
          </p>
        </div>
      )}
    </>
  );
}
