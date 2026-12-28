import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { AssistantPageView } from "../../../lib/assistantApi";
import { assistantKeys } from "../../../lib/assistantApi";
import { ApiError } from "../../../lib/externalApi";
import { saveReviewRules, workKey, type ReviewRule, type WorkSnapshot } from "../../../lib/workApi";
import type { OrgChartLeadView } from "../../../lib/orgApi";
import { FormDialog } from "../../common/FormDialog";

const tokenPattern = /^[a-z0-9][a-z0-9_-]{0,39}$/;
type DraftRule = Omit<ReviewRule, "values"> & { valuesText: string };
export function ReviewRulesEditor({
  view,
  snapshot,
  people,
  close,
}: {
  view: AssistantPageView;
  snapshot: WorkSnapshot;
  people: Record<string, OrgChartLeadView>;
  close: () => void;
}) {
  const [rev] = useState(snapshot.rev);
  const [rules, setRules] = useState<DraftRule[]>(() =>
    snapshot.reviewRules.map((rule) => ({ ...rule, valuesText: rule.values.join(", ") })),
  );
  const candidates = Object.entries(people).filter(
    ([id, person]) =>
      id !== view.id && id !== view.approver?.id && person.status === "active" && person.stage !== "watches",
  );
  const payload = rules.map(({ valuesText, ...rule }) => ({
    ...rule,
    brief: rule.brief.trim(),
    values:
      rule.scope === "all"
        ? []
        : valuesText.split(",").map((value) => value.trim().toLowerCase().replace(/^\./, "")),
  }));
  const valid =
    payload.length <= 12 &&
    new Set(payload.map((rule) => rule.reviewer)).size === payload.length &&
    payload.every(
      (rule) =>
        rule.reviewer &&
        rule.brief.length > 0 &&
        rule.brief.length <= 500 &&
        (rule.scope === "all" ||
          (rule.values.length > 0 &&
            rule.values.length <= 32 &&
            new Set(rule.values).size === rule.values.length &&
            rule.values.every((value) => tokenPattern.test(value)))),
    );
  const cache = useQueryClient();
  const save = useMutation({
    mutationFn: () => saveReviewRules(view.id, rev, payload),
    retry: false,
    onSuccess: () => {
      void cache.invalidateQueries({ queryKey: workKey(view.id) });
      void cache.invalidateQueries({ queryKey: assistantKeys.page(view.id) });
      close();
    },
  });
  const stale = save.error instanceof ApiError && save.error.status === 412;
  const update = (index: number, patch: Partial<DraftRule>) =>
    setRules((rows) => rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  return (
    <FormDialog
      open
      ground="leadwright"
      title="Edit required reviews"
      subtitle="A required review must pass for this exact output version before final approval."
      testId="review-rules-editor"
      onOpenChange={(open) => {
        if (!open && !save.isPending) close();
      }}
      className="lw-task-form fixed left-1/2 top-1/2 z-50 flex max-h-[90dvh] w-[min(40rem,calc(100%-2rem))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl shadow-xl"
      sheetClassName="lw-task-form"
    >
      <div className="org-form p-4 overflow-y-auto min-h-0">
        <p>
          Choose an active reviewer with communication permission in both directions. The final approver is
          separate. Other feedback can still be requested during work.
        </p>
        {rules.map((rule, i) => (
          <section key={i} className="org-fieldset grid gap-2">
            <div className="org-actions justify-between">
              <strong>Required review {i + 1}</strong>
              <button
                type="button"
                className="btn-outline btn-row-level"
                disabled={save.isPending}
                onClick={() => setRules((rows) => rows.filter((_, index) => index !== i))}
              >
                Remove review
              </button>
            </div>
            <label className="grid gap-1">
              Reviewer
              <select
                className="org-control"
                value={rule.reviewer}
                disabled={save.isPending}
                onChange={(e) => update(i, { reviewer: e.target.value })}
              >
                <option value="">Choose reviewer</option>
                {rule.reviewer && !candidates.some(([id]) => id === rule.reviewer) && (
                  <option value={rule.reviewer}>
                    {people[rule.reviewer]?.name ?? rule.reviewer} (unavailable)
                  </option>
                )}
                {candidates.map(([id, person]) => (
                  <option
                    key={id}
                    value={id}
                    disabled={rules.some((other, j) => j !== i && other.reviewer === id)}
                  >
                    {person.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1">
              When is this review required?
              <select
                className="org-control"
                value={rule.scope}
                disabled={save.isPending}
                onChange={(e) => update(i, { scope: e.target.value as ReviewRule["scope"], valuesText: "" })}
              >
                <option value="all">Every output</option>
                <option value="extensions">Selected file extensions</option>
                <option value="types">Declared result types</option>
              </select>
            </label>
            {rule.scope !== "all" && (
              <label className="grid gap-1">
                {rule.scope === "extensions"
                  ? "File extensions (e.g. pdf, svg, png)"
                  : "Result types (e.g. contract, release-note)"}
                <input
                  className="org-control"
                  value={rule.valuesText}
                  disabled={save.isPending}
                  onChange={(e) => update(i, { valuesText: e.target.value })}
                />
              </label>
            )}
            <label className="grid gap-1">
              Review brief
              <textarea
                className="org-control"
                rows={3}
                maxLength={500}
                value={rule.brief}
                disabled={save.isPending}
                onChange={(e) => update(i, { brief: e.target.value })}
                placeholder="What should this reviewer check?"
              />
            </label>
          </section>
        ))}
        <button
          type="button"
          className="btn-outline"
          disabled={save.isPending || rules.length >= 12}
          onClick={() =>
            setRules((rows) => [...rows, { reviewer: "", scope: "all", brief: "", valuesText: "" }])
          }
        >
          Add required review
        </button>
        {save.isError && (
          <p role="alert" className="aw-error">
            {stale
              ? "Review rules changed in another tab. Your edits are still here. Close and reopen to check the latest rules before saving."
              : "Could not save these rules. Check the reviewer’s access and communication settings, then try again."}
          </p>
        )}
        <div className="org-actions">
          <button type="button" className="btn-outline" disabled={save.isPending} onClick={close}>
            Cancel
          </button>
          <button
            type="button"
            className="btn-primary"
            disabled={!valid || save.isPending || stale}
            onClick={() => save.mutate()}
          >
            {save.isPending ? "Saving…" : "Save review rules"}
          </button>
        </div>
      </div>
    </FormDialog>
  );
}
