# Iterate Spec: campaign-board-state

- **Run ID:** iterate-2026-12-08-campaign-board-state
- **Type:** bug
- **Complexity:** medium
- **Status:** implemented

## Goal
The Campaigns lane shows each campaign's real unit list and progress while it runs, and a finished campaign leaves
the lane without a manual dismiss.

## Root cause (verified on real data of two projects, 2026-12-08)
1. `readCampaigns` reads only `<root>/.shipwright/planning/iterate/campaigns`. A running campaign keeps units added
   later (and sometimes its whole folder) only in `.worktrees/campaign-<slug>/`.
2. `VALID_STATUSES` lacks `merged`, so such a unit resolves to `pending`.
3. An events-only campaign is visible forever (`selectActiveCampaigns` returns true before any other rule) and is
   labelled `complete` because events record completed units only.
4. The orchestrator writes `complete` into the main checkout's `status.json` when a unit is built, before its PR
   merges; the campaign worktree's `loop_state.json` still says `built` / `merging` at that moment.

The worktree is NOT always the newer copy (its `status.json` lags the main one on units already built, and one
finished campaign's worktree still says all `pending`). A plain "read the worktree instead" would regress progress.

## Acceptance Criteria
- [x] AC1: With a campaign worktree present, the lane lists the union of the units of both copies (worktree order,
      then main-only units); a unit present only in the worktree appears; a campaign folder present only in the
      worktree is shown as a normal campaign (not events-only).
- [x] AC2: For a unit in both copies `complete` from either wins; otherwise the worktree's status unless it is
      still `pending`. A stale worktree never takes back progress.
- [x] AC3: Unit status `merged` in `status.json` or `campaign.md` counts as complete.
- [x] AC4: A unit the campaign loop still holds before merge (`claimed|running|built|reviewed|merging`) is not
      counted done, unless the main event log or a `merged` status proves the merge; `held` / `failed` likewise.
      A hold older than 7 days no longer counts; a hold never disables the launch buttons by itself.
- [x] AC5: A finished campaign (all units complete or lifecycle complete) leaves the active lane, also when its
      folder exists only in the worktree.
- [x] AC6: An events-only campaign stays visible while its latest recorded completion is at most 3 days old, then
      leaves the lane by itself; it is labelled `active`, never `complete`.
- [x] AC7: Launching (autonomous or one step) works for a campaign whose folder exists only in the worktree.

**Pre-build AC record (Step 2a):** frozen in `ac-record.jsonl` (adds under FR-01.33).

## Spec Impact
- **Classification:** modify
- **ADD:** none
- **MODIFY:** FR-01.33 — new criteria for AC1-AC6; the events-only criterion gains the 3-day limit.
- **REMOVE:** none

## Out of Scope
- Lane components (`CampaignsLane`, `CampaignLaneCard`, `CampaignStrip`): campaign `mobile-app` is changing them.
- Any producer change in the shipwright repo (e.g. a "campaign finished" event, or writing `complete` only after merge).
- An events-only campaign still shows `n/n`: the total is unknowable from events and the number is rendered by the card.

## Design Notes
No visual change; only which campaigns show and which status/count they carry. The lifecycle badge of a recent
events-only card reads `active`.

## Affected Boundaries
| Producer (writes) | Consumer (reads) | Format |
|---|---|---|
| campaign_init.py / campaign_progress.py (campaign worktree) | core/campaign-store.ts | campaign.md + status.json |
| autonomous_loop / loop_mark (campaign worktree) | core/campaign-loop-state.ts | loop_state.json |
| F5b work_completed | core/campaign-events.ts | events JSONL (`ts`) |
| routes/campaigns.ts | client campaignSelectors.ts | JSON (`eventsQuiet`, optional) |

Other consumers of `readCampaigns` that now see the worktree copy too: triage campaign refs (`index.ts`), mission
context facts, single-step launch. `POST /:slug/start` and assistant-work stay main-only (a campaign with a worktree
is already active, so neither is offered for it). Single-step launch reads only the spec path from the reader;
whether a unit may be launched stays the scheduler's verdict from the loop state, so the hold overlay is not needed
there. Holds are read from campaign worktrees only: the main checkout's loop file belongs to legacy campaigns and
a leftover one would lower finished campaigns.

## Confidence Calibration
- **Boundaries touched:** see table above.
- **Empirical probes run:** (1) read the real files of both projects: the worktree copy lags the main one on built
  units; (2) on three running campaigns no unit the loop has not merged has a completion event in the main log, so an
  event proves delivery; (3) the fixed route run read-only against both real projects: webui lane shows only the
  running campaign, `agent-docs` lists the worktree-only unit and does not count the open-PR unit; (4) 19 campaign
  browser specs on the isolated stack: 17 passed, 2 skipped.
- **Test Completeness Ledger:**

  | # | Testable behavior | Disposition | Evidence |
  |---|---|---|---|
  | 1 | union of units, worktree-only folder (AC1) | tested | campaigns.worktree.test.ts "campaign worktree merge" |
  | 2 | no progress taken back (AC2) | tested | "never takes progress back" |
  | 3 | `merged` is complete (AC3) | tested | "unit status 'merged'" |
  | 4 | unmerged units not done, hold age, launch guard (AC4) | tested | "units the loop still holds before merge" |
  | 5 | finished campaign leaves (AC5) | tested | campaign-worktree-state.spec.ts |
  | 6 | quiet events-only campaign leaves, label (AC6) | tested | selectors "went quiet" + route "events-only" |
  | 7 | launch of a worktree-only campaign (AC7) | tested | campaign-step-branch.test.ts |
  | 8 | route + merge + events + loop state compose | tested | campaigns.worktree.test.ts (integration) |
- **Confidence-pattern check:** depth: the review asked whether events really prove a merge, probed on real data
  (probe 2). Breadth: every row tested, none untested.

## Verification (medium+)
- **Surface:** web
- **Runner command:** Playwright spec for the campaigns lane against the isolated stack (client/e2e/flows)
- **Evidence path:** .shipwright/runs/iterate-2026-12-08-campaign-board-state/

## Internal Plan Review (opus-plan-reviewer)
- **Ran:** yes
- **Severity:** medium
- **Summary:** diagnosis sound; normalise `merged`, bound the hold, keep holds out of the launch guard, own overlay module, write down the spec-path rule.
- **Findings:** merged normalisation (medium, fix) · unbounded hold (medium, fix: 7 days) · held status vs launch guard and nextPending (medium, fix) · route past 300 lines (medium, fix: campaign-loop-overlay.ts) · spec path of worktree-only units (medium, fix: main copy when present, else the worktree copy; one-step launch allowed, loop guard applies; test pins the path) · other consumers (low, fix: listed above) · containment (low, fix) · merge rules (low, fix: tests per rule; events without any usable ts stay visible) · double worktree scan (low, decline: 130-450 ms measured per request on real projects, optional) · selector clock (low, fix: server computes `eventsQuiet`)
- **Known limitations:** none beyond the declined scan.
- **Status:** 9 fixed, 1 declined

## Internal Architecture Review (architecture-internal-reviewer)
- **Ran:** yes
- **Severity:** medium
- **Summary:** option B is the smallest correct choice.
- **Findings:** retried failed unit (medium, fix: worktree status wins over a stale failed) · abandoned loop state (medium, fix: 7-day bound) · quiet window is a heuristic (low, fix: named constant, documented in FR-01.33) · slug paths (low, fix: existing pattern + realpath guard) · unknown status values (low, decline: a warn on a 3 s poll would flood the log)
- **Known limitations:** a campaign known only from events that pauses longer than 3 days is hidden until its next completed unit.
- **Status:** 4 fixed, 1 disclosed

## External Plan Review
- glm=revise · openai=revise. Fixed: stale-hold bound, merged-beats-hold, contained resolver for launch, quiet flag computed server-side (an idle board refreshes), torn worktree reads isolated per campaign, lifecycle rule pinned by tests. Openai's high "launch must use the owning checkout": the step command carries the spec path of the copy that has the file (test pins it). Declined: moving the hold overlay into the store (the events overlay it depends on also lives in the route; the other consumers show per-unit records, not progress claims).

## Architecture Review
- **Brief:** `.shipwright/planning/iterate/iterate-2026-12-08-campaign-board-state/architecture_brief.md`
- **Verdicts:** glm=approve · openai=approve
- **Smallest thing that would do (per reviewers):** as proposed
- **Findings:** a producer "campaign finished" event should replace the 3-day window one day (accepted, noted at the constant); no webui-owned finished record (agreed).
- **Reconciliation:** the plan had rejected "read the worktree only" because that copy lags on real data; no reviewer argued for it.

## External Code Review
- glm=approve · openai=revise. Fixed: `merged` in either source proves delivery; a unit awaiting merge is never offered as next; the slug folder must resolve inside its campaigns folder. Declined: `resolveCampaignsDir` has one constant location (glm); a failed or escalated unit stays offered as next on purpose.
