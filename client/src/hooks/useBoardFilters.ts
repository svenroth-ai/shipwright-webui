/*
 * useBoardFilters — the board's status + lead-tag filter state, and the
 * derived filtered task list (FR-04.11, V3). Extracted out of
 * TaskBoardPage.tsx (iterate-2026-09-01-lead-board-surface) — the status
 * filter was already inline there; folding the lead-tag filter in alongside
 * it (rather than as a sibling hook) keeps TaskBoardPage.tsx under its bloat
 * baseline instead of raising it (code review finding: the two hooks were
 * pulling in opposite directions on the same file's line count).
 *
 * Both status/lead-tag filters are multi-select `Set`s, empty = "All" (no
 * filter), OR-within-group. Status and lead-tag are independent axes, ANDed
 * together in `filteredTasks`. Each filter's own per-option counts are
 * computed on `projectFiltered` alone — independent of the OTHER filter and
 * of itself — so counts stay stable as the user toggles either one
 * (GitHub/Linear filter-bar convention, matches the pre-existing
 * `statusCounts` behavior). The Bot menu's "All" row total is
 * `projectFiltered.length` for the same reason: lead-tag buckets can overlap
 * (a task can carry more than one prefix) and are not exhaustive (an
 * ordinary task carries none), so a sum of the three would double-count and
 * under-represent (code review finding) — the total is reported directly,
 * on the same basis as the per-prefix counts, not derived from them.
 *
 * `claimFilter` (FR-04.22, iterate-2026-09-02-claim-chip-filter) is a THIRD,
 * independent axis — a plain boolean (there's exactly one condition: does
 * the task carry `claimedBy`), ANDed in alongside the other two. It is keyed
 * off `claimedBy`, never `state` — section 5.2 of the lead-model spec: a
 * claim doesn't touch `state`, so filtering on `state` would break silently
 * once leadwright's L11 removes the `state = "active"` side-effect.
 *
 * iterate-2026-12-02-board-task-state-search-triage-perf (GitHub #660) adds
 * three more independent axes, ANDed in the same way: free-text `search`
 * (title + description), the user-owned TASK state, and free `tags` (any/all).
 * The status filter is the SESSION state (technical, derived by code); the
 * task-state filter is the content-level one. Their counts, like the others,
 * are computed on `projectFiltered` alone so they stay stable while toggling.
 */
import { useCallback, useMemo, useState } from "react";

import type { ExternalTask, ExternalTaskState } from "../lib/externalApi";
import { LEAD_TAG_PREFIXES, hasPrefix, matchesAnyLeadPrefix, type LeadTagPrefix } from "../lib/leadTags";
import {
  countTags,
  countTaskStates,
  matchesSearch,
  matchesTags,
  matchesTaskState,
  parseSearch,
  type TagMode,
} from "../lib/boardFilterModel";

const toggled = <T,>(prev: Set<T>, v: T): Set<T> => {
  const next = new Set(prev);
  if (next.has(v)) next.delete(v);
  else next.add(v);
  return next;
};

export function useBoardFilters(projectFiltered: ExternalTask[]) {
  const [statusFilter, setStatusFilter] = useState<Set<ExternalTaskState>>(() => new Set());
  const toggleStatus = useCallback((s: ExternalTaskState) => {
    setStatusFilter((prev) => {
      const next = new Set(prev);
      if (next.has(s)) next.delete(s);
      else next.add(s);
      return next;
    });
  }, []);
  const clearStatusFilter = useCallback(() => {
    setStatusFilter(new Set());
  }, []);

  const [leadTagFilter, setLeadTagFilter] = useState<Set<LeadTagPrefix>>(() => new Set());
  const toggleLeadTag = useCallback((prefix: LeadTagPrefix) => {
    setLeadTagFilter((prev) => {
      const next = new Set(prev);
      if (next.has(prefix)) next.delete(prefix);
      else next.add(prefix);
      return next;
    });
  }, []);
  const clearLeadTagFilter = useCallback(() => {
    setLeadTagFilter(new Set());
  }, []);

  const [claimFilter, setClaimFilter] = useState(false);
  const toggleClaim = useCallback(() => setClaimFilter((prev) => !prev), []);
  const clearClaimFilter = useCallback(() => setClaimFilter(false), []);

  const [search, setSearch] = useState("");
  const [taskStateFilter, setTaskStateFilter] = useState<Set<string>>(() => new Set());
  const toggleTaskState = useCallback((id: string) => setTaskStateFilter((p) => toggled(p, id)), []);
  const clearTaskStateFilter = useCallback(() => setTaskStateFilter(new Set()), []);
  const [tagFilter, setTagFilter] = useState<Set<string>>(() => new Set());
  const [tagMode, setTagMode] = useState<TagMode>("any");
  const toggleTag = useCallback((tag: string) => setTagFilter((p) => toggled(p, tag)), []);
  const clearTagFilter = useCallback(() => setTagFilter(new Set()), []);

  const clearAllFilters = useCallback(() => {
    clearStatusFilter();
    clearLeadTagFilter();
    clearClaimFilter();
    clearTaskStateFilter();
    clearTagFilter();
    setSearch("");
  }, [clearStatusFilter, clearLeadTagFilter, clearClaimFilter, clearTaskStateFilter, clearTagFilter]);

  const filteredTasks = useMemo<ExternalTask[]>(() => {
    let out = projectFiltered;
    if (statusFilter.size > 0) out = out.filter((t) => statusFilter.has(t.state));
    if (leadTagFilter.size > 0) {
      out = out.filter((t) => matchesAnyLeadPrefix(t.tags, leadTagFilter));
    }
    if (claimFilter) out = out.filter((t) => Boolean(t.claimedBy));
    const terms = parseSearch(search);
    if (terms.length > 0) out = out.filter((t) => matchesSearch(t, terms));
    if (taskStateFilter.size > 0) out = out.filter((t) => matchesTaskState(t, taskStateFilter));
    if (tagFilter.size > 0) out = out.filter((t) => matchesTags(t, tagFilter, tagMode));
    return out;
  }, [projectFiltered, statusFilter, leadTagFilter, claimFilter, search, taskStateFilter, tagFilter, tagMode]);

  const taskStateCounts = useMemo(() => countTaskStates(projectFiltered), [projectFiltered]);
  const tagCounts = useMemo(() => countTags(projectFiltered), [projectFiltered]);

  const statusCounts = useMemo<Record<ExternalTaskState, number>>(() => {
    const seed: Record<ExternalTaskState, number> = {
      draft: 0,
      awaiting_external_start: 0,
      active: 0,
      idle: 0,
      done: 0,
      launch_failed: 0,
      jsonl_missing: 0,
    };
    for (const t of projectFiltered) {
      if (t.state in seed) seed[t.state] += 1;
    }
    return seed;
  }, [projectFiltered]);

  const leadTagCounts = useMemo<Record<LeadTagPrefix, number>>(() => {
    const seed: Record<LeadTagPrefix, number> = {
      [LEAD_TAG_PREFIXES[0]]: 0,
      [LEAD_TAG_PREFIXES[1]]: 0,
      [LEAD_TAG_PREFIXES[2]]: 0,
    };
    for (const t of projectFiltered) {
      for (const prefix of LEAD_TAG_PREFIXES) {
        if (hasPrefix(t.tags, prefix)) seed[prefix] += 1;
      }
    }
    return seed;
  }, [projectFiltered]);

  // Any filter active + zero results, but the project genuinely has tasks —
  // distinct from the A07 "zero tasks at all" empty state. Adding a third
  // filter axis plus a one-click BellDot toggle makes this trivially easy to
  // hit by accident (internal plan review), so both view modes get a "clear
  // filters" affordance instead of three silently-empty columns or an empty
  // table.
  const noFilterMatches =
    (statusFilter.size > 0 ||
      leadTagFilter.size > 0 ||
      claimFilter ||
      search.trim() !== "" ||
      taskStateFilter.size > 0 ||
      tagFilter.size > 0) &&
    filteredTasks.length === 0 &&
    projectFiltered.length > 0;

  return {
    statusFilter,
    toggleStatus,
    clearStatusFilter,
    statusCounts,
    leadTagFilter,
    toggleLeadTag,
    clearLeadTagFilter,
    leadTagCounts,
    leadTagTotal: projectFiltered.length,
    claimFilter,
    toggleClaim,
    clearClaimFilter,
    search,
    setSearch,
    taskStateFilter,
    toggleTaskState,
    clearTaskStateFilter,
    taskStateCounts,
    tagFilter,
    toggleTag,
    clearTagFilter,
    tagCounts,
    tagMode,
    setTagMode,
    filteredTasks,
    noFilterMatches,
    clearAllFilters,
  };
}
