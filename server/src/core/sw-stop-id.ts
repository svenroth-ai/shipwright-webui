/*
 * sw-stop-id.ts — the identifier of the stop a card or page was drawn from
 * (`stop_id` of the status export). The browser sends it back with an answer or
 * a Resume and `sw` refuses the write when another stop is open by then. The
 * server never reads it again at submit time: that would defeat the check.
 */

const SW_STOP_ID = /^[0-9a-f]{32}$/;

/** What `sw` says when the identifier is not the one of the open stop; it records nothing. */
export const SW_CORE_QUESTION_GONE = "The question is no longer the open one; export status again.";
/** What the owner reads instead. */
export const SW_QUESTION_GONE = "This question is no longer the open one. The page now shows the current state.";

/** What to say when `sw` failed a write that carried the identifier. The text chooses the sentence and nothing else. */
export const swStopRefusal = (reason: string): string => (reason === SW_CORE_QUESTION_GONE ? SW_QUESTION_GONE : reason);

/** The identifier a request carries; undefined without one (older core); null when it is not one. */
export function swStopIdOf(value: unknown): string | undefined | null {
  if (value === undefined || value === null) return undefined;
  return typeof value === "string" && SW_STOP_ID.test(value) ? value : null;
}
