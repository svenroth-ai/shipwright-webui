/*
 * WatcherItemLines — the two lines a watcher's item adds under its title (assistant-sessions WU 12, AS-6): the
 * question it answers (the element the item's row points to with `aria-describedby`, so a screen reader reads the
 * question with the proposal) and Leadwright's own words for the item (why it waits; for a notice, what it says).
 *
 * Pure display. Nothing here writes into a session: Discuss (in `AssistantItemActions`) only navigates.
 */
import type { AssistantItemView } from "../../lib/itemsApi";
import { watcherSituation } from "./assistantItemModel";

/** The id of an item's question line; the row (or the sheet) names it in `aria-describedby`. null for any item that is not a watcher's. `place` keeps the row's and the sheet's ids apart. */
export const watcherQuestionId = (item: AssistantItemView, place: "row" | "sheet" = "row"): string | null =>
  item.watcher === null || item.watcher === undefined ? null : `ax-question-${place}-${item.itemId}`;

const TONE = { dark: "text-white/75", light: "text-[var(--body,#44403c)]" } as const;

/**
 * `question={false}`: the item sits right under the Inbox row of the question it answers (WU 12 rework), which already
 * shows that question; the row then points its aria-describedby at that row instead of a line of its own.
 */
export function WatcherItemLines({ item, tone, testIdBase, place = "row", question = true }: { item: AssistantItemView; tone: keyof typeof TONE; testIdBase: string; place?: "row" | "sheet"; question?: boolean }) {
  const w = item.watcher;
  const id = watcherQuestionId(item, place);
  if (w === null || w === undefined || id === null) return null;
  const session = w.sessionTitle === null ? "The session it watches" : `The session "${w.sessionTitle}"`;
  const asked = w.questionText === null ? "" : ` asked: "${w.questionText}"`;
  return (
    <>
      {question && (
        <p id={id} className={`m-0 basis-full text-[12px] ${TONE[tone]} [overflow-wrap:anywhere]`} data-testid={`${testIdBase}-question`}>
          {session}
          {asked}
        </p>
      )}
      {/* Leadwright cuts the preview in its reason at 600 characters (daemon/watcher-send.ts answerPreview); near that length the answer may be longer. */}
      {w.proposedAnswer !== null && w.proposedAnswer.length >= 590 && w.fullAnswer === null && (
        <p className={`m-0 basis-full text-[12px] ${TONE[tone]}`} data-testid={`${testIdBase}-cut`}>
          {watcherSituation(item) === "sends"
            ? "Only the start of the answer is shown; approving sends the full answer, which is not shown here."
            : "Only the start of the answer is shown; the full answer is not shown here."}
        </p>
      )}
      {/* WU 5: the full text, its length and its hash, before Approve (the preview above is cut at 600 characters). */}
      {w.fullAnswer != null && (w.fullAnswer.length >= 590 || w.fullAnswer !== w.proposedAnswer) && (
        <pre className={`m-0 max-h-48 basis-full overflow-auto whitespace-pre-wrap rounded border border-white/15 p-2 font-sans text-[12px] ${TONE[tone]} [overflow-wrap:anywhere]`} data-testid={`${testIdBase}-full`} tabIndex={0}>
          {w.fullAnswer}
        </pre>
      )}
      {w.answerSha256 != null && (
        <p className={`m-0 basis-full text-[12px] ${TONE[tone]} [overflow-wrap:anywhere]`} data-testid={`${testIdBase}-hash`}>
          Answer length {w.answerLength ?? "unknown"} characters, sha256 <code>{w.answerSha256}</code>
        </p>
      )}
      {w.why !== null && (
        <p className={`m-0 basis-full whitespace-pre-wrap text-[12px] ${TONE[tone]} [overflow-wrap:anywhere]`} data-testid={`${testIdBase}-why`}>
          {w.why}
        </p>
      )}
    </>
  );
}
