/*
 * ConsentLine — what the operator said when he gave Go in the session (wake-session WU 5, FR-01.79; brief 6): an item
 * decided with `operator-turn:<turn>` shows his consent turn text next to it, so the Inbox and the audit agree on what he
 * approved. Pure display; nothing here decides or writes.
 */
import type { AssistantItemView } from "../../lib/itemsApi";
import { decidedInSession } from "./assistantItemModel";

const TONE = { dark: "text-white/75", light: "text-[var(--body,#44403c)]" } as const;

export function ConsentLine({ item, tone, testIdBase }: { item: AssistantItemView; tone: keyof typeof TONE; testIdBase: string }) {
  if (!decidedInSession(item)) return null;
  return (
    <p className={`m-0 basis-full whitespace-pre-wrap text-[12px] ${TONE[tone]} [overflow-wrap:anywhere]`} data-testid={`${testIdBase}-consent`}>
      You said, in the session: {item.consentText === null ? "(the words were not recorded)" : `"${item.consentText}"`}
    </p>
  );
}
