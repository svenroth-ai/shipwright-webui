/*
 * The lines under an entry's decision buttons: why a button is off, the error
 * of the last decision, and the hold after a lost reply with its "Check again"
 * (`lib/heldDecision.ts`). An Inbox row shows them always, also while its
 * buttons are hidden or behind the three dots.
 */
const LOOK = {
  dark: { note: "text-[12px] text-white/75", error: "inbox-row-error" },
  light: { note: "text-[12px] text-[var(--muted)]", error: "text-[12px] text-[var(--err)]" },
  chat: { note: "text-[12px] text-[var(--chat-muted)]", error: "text-[12px] text-[var(--chat-err)] whitespace-pre-wrap [overflow-wrap:anywhere]" },
} as const;

interface Props {
  note?: string | null;
  noteId?: string;
  error: string | null;
  held: boolean;
  onRecheck: () => void;
  tone: keyof typeof LOOK;
  testIdBase: string;
}

export function DecisionNotes({ note = null, noteId, error, held, onRecheck, tone, testIdBase }: Props) {
  const look = LOOK[tone];
  if (note === null && error === null && !held) return null;
  return (
    <>
      {note !== null && (
        <p id={noteId} className={`m-0 mt-1 ${look.note}`} data-testid={`${testIdBase}-note`}>
          {note}
        </p>
      )}
      {error !== null && (
        <p role="alert" className={`m-0 mt-1 ${look.error}`} data-testid={`${testIdBase}-error`}>
          {error}
        </p>
      )}
      {held && (
        <p className={`m-0 mt-1 ${look.note}`} data-testid={`${testIdBase}-held`}>
          Checking whether it was decided before you can try again.{" "}
          <button type="button" className="underline" onClick={onRecheck} data-testid={`${testIdBase}-recheck`}>
            Check again
          </button>
        </p>
      )}
    </>
  );
}
