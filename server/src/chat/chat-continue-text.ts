/*
 * chat-continue-text.ts — the fixed message the server sends into a chat whose turn a restart cut off (FR-01.86). It is a
 * reserved, versioned constant: the session log holds only the text, so the rebuild recognises EVERY text ever used. A new
 * wording gets a new constant and is ADDED to the list; an old one never leaves it.
 */
const CONTINUE_TEXT_V1 =
  "The Command Center was restarted. This interrupted your last turn and any command that was running. Continue where you stopped. " +
  "Before you repeat anything that was running, check its state, because it may have finished or had an effect. " +
  "Do not restart or deploy the Command Center again without first checking whether that already happened. " +
  "Anything that was waiting for an answer or an approval was not answered: ask for it again.";

export const CONTINUE_TEXT = CONTINUE_TEXT_V1;
export const CONTINUE_TEXTS: readonly string[] = [CONTINUE_TEXT_V1];
export const isContinueText = (text: string): boolean => CONTINUE_TEXTS.includes(text);
