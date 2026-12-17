# Iterate Spec: terminal-history

- **Run ID:** iterate-2026-12-17-terminal-history
- **Type:** bug
- **Complexity:** medium
- **Status:** draft

## Goal
Terminal history keeps its three promises (campaign unit W1): history off writes no screen snapshot, Clear history also wipes the snapshot and the live screen of a running terminal, and snapshots obey the retention period.

## Acceptance Criteria
- [ ] Given history is off, when a terminal produces output, is closed by its last viewer or is stopped, then no snapshot file is written; a running terminal keeps its in-memory restore; a snapshot from before the switch is not replayed.
- [ ] Given a task whose terminal is not running, when the user clears history, then the snapshot file is gone and the next attach replays nothing.
- [ ] Given a running terminal, when the user clears history, then the next attach shows nothing from before the clear and a later detach (or a write already in flight) does not put the old screen back.
- [ ] Given a snapshot older than retention of a task that is not active and has no running terminal, when the boot or daily sweep runs, then it is deleted, also while history is off; younger ones and those of active tasks / running terminals stay.
- [ ] A decision record states the partial reversal of ADR-088 and the irreversibility of deleting old snapshots.

**Pre-build AC record (Step 2a):** frozen in `ac-record.jsonl` (change FR-01.28.AC19, change FR-01.28.AC20, add one AC at the end of FR-01.28 so no id shifts).

## Spec Impact
- **Classification:** modify, add
- **ADD** (new FR appended): none (one new AC under FR-01.28)
- **MODIFY** (existing FR changed): FR-01.28 - Clear history and sweep bullets name the snapshot with Given/When/Then; a new bullet covers history off. The disabled-mode bullet is kept unchanged.
- **REMOVE:** none

## Out of Scope
- Deleting old `.log` files while history is off (ScrollbackStore disabled-mode contract is a documented no-op).
- Changing the client UI; changing snapshot format; the PTY-host adoption replay (#771).
- A setting to make history-off also kill the live in-memory restore (judgement of the unit: it stays).

## Design Notes
Server only. No UI surface changes.

## Affected Boundaries
| Producer (writes) | Consumer (reads) | Format |
|---|---|---|
| pty-manager flush/finalize -> snapshot-store write | ws replay (resolveReplaySnapshot / tryReadSnapshot) | `<taskId>.snapshot` text envelope v2 |

The envelope format is unchanged; only when it is written, replayed and deleted changes.

## Confidence Calibration
- **Boundaries touched:** snapshot files in the scrollback directory (write, replay read, delete).
- **Empirical probes run:** terminal-history.test.ts lists the directory on disk after each action (off/on transition + restart, clear not running, clear running, clear vs in-flight flush, clear vs exit finalize, history off with no directory); snapshot-sweep.test.ts lists after sweep passes. The tests were run against the old code (stubs for the new methods): 7 of 9 failed for the defect reasons.
- **Test Completeness Ledger:** see F5 block.
- **Confidence-pattern check:** depth: race (flush parked at serialize vs clear; finalize vs clear) probed with real mirror; breadth: every AC has a disk-listing test.

## Verification (medium+)
- **Surface:** web
- **Runner command:** isolated-stack.mjs + Playwright spec `client/e2e/flows/terminal-history-clear.spec.ts`
- **Evidence path:** `.shipwright/runs/iterate-2026-12-17-terminal-history/`

## Internal Plan Review (opus-plan-reviewer)
- **Ran:** yes
- **Severity:** high
- **Summary:** Race design checks out; the blocking point was the full-reset (RIS) mirror clear, which drops terminal modes of a running TUI.
- **Findings:** RIS drops modes (high) fixed: mode-preserving erase, alt-screen aware, tests assert modes survive. Retention removes done tasks' replay after 1 day (medium) disclosed in ADR. Clear with history off leaves old .log (medium) disclosed (ScrollbackStore disabled no-op, out of scope). Clear stops at first failing disk clear (medium) fixed: both clears run, first failure reported. Fence bumped before UUID check (low) fixed: id validated first. Boot sweep before PTY-host adoption (low) fixed: boot pass runs after adoption. isActive per entry (low) fixed: only for expired. Doc drift in snapshot-preserve (low) fixed; regression_guards has no entry 18 (documented in ADR instead).
- **Known limitations:** done/draft tasks lose terminal replay after retention (default 1 day); pre-switch .log files stay while history is off; fence map is not pruned (bounded by valid task ids).
- **Status:** 6 fixed, 2 disclosed, 0 declined

## Internal Architecture Review (architecture-internal-reviewer)
- **Ran:** yes
- **Severity:** medium
- **Summary:** Build option A; reject C (breaks the Clear constraint), B fixes less.
- **Findings:** PTY-host copy (medium): checked, the host keeps no screen copy, re-adoption replays from the log which Clear deletes (test asserts readSync is empty after clear). Open browser views not wiped (low): stated in ADR and Decisions. History-off residue on disk (low): stated in ADR. Fence vs queue (low): fence is checked synchronously before the queued write and clear drains the queue, no second lock. Sweep delete guards (low): re-check inside the queue, UUID-only names.
- **Known limitations:** none beyond the above
- **Status:** 4 fixed, 1 disclosed, 0 declined

## Architecture Review
- **Brief:** `.shipwright/planning/iterate/iterate-2026-12-17-terminal-history/architecture_brief.md`
- **Verdicts:** glm=approve · openai=approve
- **Smallest thing that would do (per reviewers):** as proposed (option A)
- **Findings:** none blocking; keep the clear fence invariant documented (ADR).
- **Reconciliation:** option B (drop the live mirror while history is off) was considered by both reviewers and judged different, not smaller; kept the live restore per the unit decision.

(Plan review, external: glm=revise, openai=revise; findings triaged: mid-clear attach and RIS handled by the mode-preserving clear plus double fence bump, age re-check inside the queue covered by a test, init-on-restart is boot-only.)
