import { useOrgChart } from "../../../hooks/useOrgChart";
import { MenuSelect } from "../../common/MenuSelect";
/*
 * 2-column grid of the 5 leadwright-routing inputs.
 *
 * Rendering is opt-in per action via `modal_fields` (see useNewIssueFormDerived
 * — the `showLead*` flags). When all five are off this returns null so the
 * body component's JSX stays clean.
 *
 * Also gated on org-chart presence — same posture as the Org nav entry
 * (FR-01.71, `useOrgChartPresence()`): hidden ONLY on a confirmed "absent"
 * (no org chart installed, so nothing would ever route on these fields);
 * "loading"/"broken" still render, fail visible rather than fail hidden.
 * Gated HERE rather than at each of the four modal mount sites (Generic /
 * Iterate / Pipeline / Task) so there is exactly one place this check lives.
 *
 * The submit hook splits Tags + BlockedBy on commas / trims / filters
 * empties before forwarding to the create POST body.
 */

import type { Dispatch, SetStateAction } from "react";

import { FieldLabel } from "./FieldLabel";
import { DomainSelect } from "../../common/DomainSelect";
import { useDomainVocabulary } from "../../../hooks/useDomainVocabulary";
import { useOrgChartPresence } from "../../../hooks/useOrgChartPresence";
import { useTagSuggestions } from "../../../hooks/useTagSuggestions";
import { TagChipsInput } from "../../common/TagChipsInput";

export interface LeadwrightFieldsProps {
  showLeadDomain: boolean;
  assignmentHint?: boolean;
  showLeadPriority: boolean;
  showLeadComplexityHint: boolean;
  showLeadTags: boolean;
  showLeadBlockedBy: boolean;
  leadDomain: string;
  setLeadDomain: Dispatch<SetStateAction<string>>;
  leadPriority: "" | "P0" | "P1" | "P2" | "P3";
  setLeadPriority: Dispatch<SetStateAction<"" | "P0" | "P1" | "P2" | "P3">>;
  leadComplexityHint: "" | "small" | "medium" | "large";
  setLeadComplexityHint: Dispatch<
    SetStateAction<"" | "small" | "medium" | "large">
  >;
  leadTagsRaw: string;
  setLeadTagsRaw: Dispatch<SetStateAction<string>>;
  leadBlockedByRaw: string;
  setLeadBlockedByRaw: Dispatch<SetStateAction<string>>;
}

export function LeadwrightFieldsFragment(props: LeadwrightFieldsProps) {
  const tagSuggestions = useTagSuggestions(undefined);
  const {
    showLeadDomain,
    showLeadPriority,
    showLeadComplexityHint,
    showLeadTags,
    showLeadBlockedBy,
  } = props;
  const domainVocabulary = useDomainVocabulary();
  const chart=useOrgChart(false).data;
  const assistant=chart?.leads&&Object.hasOwn(chart.leads,props.leadDomain)?chart.leads[props.leadDomain]:undefined;
  const orgPresence = useOrgChartPresence();

  if (orgPresence === "absent") return null;
  if (
    !showLeadDomain &&
    !showLeadPriority &&
    !showLeadComplexityHint &&
    !showLeadTags &&
    !showLeadBlockedBy
  )
    return null;
  const inputClassName =
    "w-full rounded-[var(--radius-button,8px)] border-[1.5px] border-[var(--color-border,#e0dbd4)] bg-[var(--color-surface,#fff)] px-3 py-2 text-[13px] outline-none focus:border-[var(--color-primary,#6b5e56)]";
  return (
    <div data-testid="new-issue-lead-fields" className="grid grid-cols-2 gap-3">
      {showLeadDomain && (
        <FieldLabel label="Domain" hint="optional — routing key">
          <DomainSelect
            value={props.leadDomain}
            onChange={props.setLeadDomain}
            domains={domainVocabulary.data?.domains ?? []}
            unclaimedCounts={domainVocabulary.data?.unclaimedCounts}
            className={inputClassName}
            createInputClassName={inputClassName}
            testIdPrefix="new-issue-domain-input"
            unavailable={domainVocabulary.isError}
          />
        </FieldLabel>
      )}
      {showLeadPriority && (
        <FieldLabel label="Priority" hint="optional">
          <MenuSelect aria-label="Priority"
            value={props.leadPriority}
            onChange={nextValue => props.setLeadPriority(nextValue as typeof props.leadPriority)
            }
            data-testid="new-issue-priority-select"
            className="w-full rounded-[var(--radius-button,8px)] border-[1.5px] border-[var(--color-border,#e0dbd4)] bg-[var(--color-surface,#fff)] px-3 py-2 text-[13px] outline-none focus:border-[var(--color-primary,#6b5e56)]"
          >
            <option value="">— unset —</option>
            <option value="P0">P0 (critical)</option>
            <option value="P1">P1 (high)</option>
            <option value="P2">P2 (medium)</option>
            <option value="P3">P3 (low)</option>
          </MenuSelect>
        </FieldLabel>
      )}
      {showLeadDomain&&props.assignmentHint&&assistant&&<p className="col-span-2 m-0 text-xs">Save to Backlog to assign this task to {assistant.name}. Launch starts it directly.</p>}
      {showLeadComplexityHint && (
        <FieldLabel label="Complexity hint" hint="optional">
          <MenuSelect aria-label="Complexity hint"
            value={props.leadComplexityHint}
            onChange={nextValue => props.setLeadComplexityHint(
                nextValue as typeof props.leadComplexityHint,
              )
            }
            data-testid="new-issue-complexity-hint-select"
            className="w-full rounded-[var(--radius-button,8px)] border-[1.5px] border-[var(--color-border,#e0dbd4)] bg-[var(--color-surface,#fff)] px-3 py-2 text-[13px] outline-none focus:border-[var(--color-primary,#6b5e56)]"
          >
            <option value="">— unset —</option>
            <option value="small">small</option>
            <option value="medium">medium</option>
            <option value="large">large</option>
          </MenuSelect>
        </FieldLabel>
      )}
      {showLeadTags && (
        <FieldLabel label="Tags" hint="optional — Enter or comma adds a tag">
          <TagChipsInput
            value={props.leadTagsRaw}
            onChange={props.setLeadTagsRaw}
            suggestions={tagSuggestions}
            testId="new-issue-tags-input"
            placeholder="auth, billing"
          />
        </FieldLabel>
      )}
      {showLeadBlockedBy && (
        <FieldLabel
          label="Blocked by"
          hint="optional — taskIds, comma-separated"
        >
          <input
            type="text"
            value={props.leadBlockedByRaw}
            onChange={(e) => props.setLeadBlockedByRaw(e.target.value)}
            data-testid="new-issue-blocked-by-input"
            placeholder="task-x, task-y"
            className="w-full rounded-[var(--radius-button,8px)] border-[1.5px] border-[var(--color-border,#e0dbd4)] bg-[var(--color-surface,#fff)] px-3 py-2 text-[13px] outline-none focus:border-[var(--color-primary,#6b5e56)]"
          />
        </FieldLabel>
      )}
    </div>
  );
}
