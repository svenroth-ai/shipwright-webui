/*
 * SkillLearningsAside — the assistant's learning lines that are awaiting review,
 * beside the skill editor (FR-01.81): read and copy only, so the operator can
 * work them into the skill. A failed read never blocks editing.
 */
import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";

import { cliErrorText } from "../../../lib/assistantApi";
import { copyText } from "../../../lib/clipboard";
import { fetchLearningList, learningKeys } from "../../../lib/learningsApi";

const muted = "text-[12px] text-[var(--color-muted,#6b7280)]";

export function SkillLearningsAside({ assistantId, before }: { assistantId: string; before?: ReactNode }) {
  const [status, setStatus] = useState<{ line: number; text: string } | null>(null);
  const list = useQuery({
    queryKey: learningKeys.list(assistantId),
    queryFn: () => fetchLearningList(assistantId),
    retry: false,
    refetchOnWindowFocus: false,
  });
  const open = list.data?.lines.filter((l) => !l.folded) ?? [];
  const copy = (line: number, text: string) => {
    copyText(text).then(
      () => setStatus({ line, text: "Copied." }),
      () => setStatus({ line, text: "Copying failed; select the line and copy it by hand." }),
    );
  };

  return (
    <aside
      aria-label="Learnings awaiting review"
      data-testid="skill-learnings"
      className="flex max-h-[28vh] shrink-0 flex-col gap-2 overflow-auto border-t border-[var(--color-border,#e0dbd4)] p-3 [&>*]:shrink-0 md:max-h-none md:w-[300px] md:border-l md:border-t-0"
    >
      {before}
      <h3 className="m-0 text-[12px] font-semibold">Learnings awaiting review</h3>
      {list.isPending && <p className={muted} role="status">Reading the learnings…</p>}
      {list.isError && <p className={muted} data-testid="skill-learnings-error">Couldn't read the learnings: {cliErrorText(list.error)}</p>}
      {list.isSuccess && open.length === 0 && <p className={muted} data-testid="skill-learnings-empty">None: everything is folded.</p>}
      {open.map((l) => (
        <div key={l.line} className="rounded-[6px] border border-[var(--color-border,#e0dbd4)] p-2" data-testid="skill-learning-line">
          <p className="m-0 select-text whitespace-pre-wrap break-words text-[12px]">{l.text}</p>
          <div className="mt-1 flex items-center gap-2">
            <button type="button" className="rounded-[6px] border border-[var(--color-border,#e0dbd4)] px-2 py-0.5 text-[12px] font-medium" onClick={() => copy(l.line, l.text)} data-testid="skill-learning-copy">
              Copy
            </button>
            {status?.line === l.line && <span className={muted} role="status">{status.text}</span>}
          </div>
        </div>
      ))}
    </aside>
  );
}
