# Mini-Plan — iterate-2026-12-08-campaign-board-state

## Files
- new `server/src/core/campaign-spec-meta.ts` — move `deriveSpecMeta` out of `campaign-store.ts` (300-line limit).
- new `server/src/core/campaign-worktree-merge.ts` — merge the main and worktree views of one campaign; resolve a
  campaign's folder (main or worktree).
- edit `server/src/core/campaign-store.ts` — accept `merged`; `readCampaigns` also reads
  `<worktree>/.shipwright/planning/iterate/campaigns/<slug>` (realpath-contained) and merges.
- edit `server/src/core/campaign-loop-state.ts` — also report units held before merge (worktree loop states only,
  no 6 h stale window: an open PR stays open).
- edit `server/src/routes/campaigns.ts` — after events overlay and the attached-run flag, lower a `complete` step the
  loop still holds and the events do not confirm; recompute done/nextPending; a `complete` lifecycle becomes `active`.
- edit `server/src/core/campaign-events.ts` / `campaign-types.ts` — events-only campaigns carry `lastEventAt`.
- edit `server/src/external/launch/campaign-branch.ts`, `campaign-step-branch.ts` — existence check includes the worktree.
- edit `client/src/lib/campaignSelectors.ts`, `campaignsApi.ts` (type only) — 3-day window, label.

## Merge rules
- Unit set: union; worktree order first. Status: more advanced wins. Spec path: main copy when present.
- Lifecycle: `complete` if a copy that says so knows every unfinished unit; else `active` when either copy has a
  status (a campaign with a worktree has been started, so `draft` is stale); else null.

## Work breakdown (TDD, in order)
1. `merged` + worktree merge (unit tests with temp trees).
2. Loop hold overlay (route test).
3. `lastEventAt` + selectors (unit tests).
4. Launch branches (launch tests).
5. Playwright lane spec.

## Alternative approach (rejected)
Read the worktree copy instead of the main one. Rejected: on real data the worktree copy lags (stale `pending`),
which would take back progress and revive a finished campaign.

## Events-only finish signal
Events record completions only, so no event says "campaign finished". Quiet time is the only signal available on a
clone; 3 days.
