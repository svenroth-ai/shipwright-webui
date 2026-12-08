# Architecture brief: Campaigns lane shows stale or wrong campaign state

## Problem
The board reads campaign files from the main checkout plus the event log. A running campaign keeps newer unit lists
(sometimes its whole folder) in its own worktree `.worktrees/campaign-<slug>/`. The worktree copy can also LAG the
main copy. The unit status `merged` is unknown to the reader. The main copy marks a unit complete when it is built,
before its pull request merges. A campaign known only from completion events (deployed clone) never leaves the lane;
events record completions only, so nothing says "campaign finished".

## Constraints
- The web app is read-only on campaign files, loop state and events.
- Deployed clones without any campaign folder must keep showing running campaigns.
- Lane UI components are being changed by another campaign; do not touch them.
- No producer (shipwright repo) change in this run.

## Options
A. Read the worktree copy instead of the main copy.
B. Merge both copies per unit (union of units, more advanced status wins), lower "complete" for units the loop state
   still holds before merge unless events confirm them, and expire events-only campaigns after 3 quiet days.
C. Derive everything from loop_state.json and events, ignore status.json.
D. Persist a webui-owned "finished" record per campaign.
