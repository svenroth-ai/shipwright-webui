# Requirements audit (unit U9c, iterate-2026-12-09-webui-reqs)

This is a one-time snapshot, not a maintained register. Spec checked: `.shipwright/planning/01-adopted/spec.md` against main. Line numbers in this file are those of the spec before this run.

## Counts

Requirements (42): keep 24, rewrite 11, rewrite, part unsure 2, skipped (open PR) 1, unsure 4

Criteria (617): keep 482, remove 16, rewrite 71, skipped (open PR) 4, unsure 44

## How deep a `keep` goes

Every row and criterion was read. Backticked file names and identifiers were checked mechanically against the source. Older criteria and every doubtful one were traced into the code. A `keep` on a recent criterion (written with the change it describes) rests on reading it plus spot checks, not on a line-by-line trace; it is weaker evidence than a rewrite or removal, which each name a source.

## Open questions

### lost control

- `inbox-dismiss` (possible code defect): A waiting question in the Inbox can no longer be dismissed; only an assistant's question can. Should dismissing come back? Proposal: Restore a dismiss control (code change); keep the criterion.
- `pr-pill` (possible code defect): A pull request's open or merged status is no longer shown anywhere (the card that showed it is not mounted). Should the status come back? Proposal: Show the status on the Mission PR link; keep the criterion.

### screen content

- `diagnostics-content`: Diagnostics no longer shows the profile folder or sample commands. Do you still want them? Proposal: Drop them from the requirement and both criteria; the page is enough without.
- `about-to-run`: The 'about to run' banner shows the full command while pending, without collapsing and without a two-second success state. Is that fine? Proposal: Accept today's behaviour and reword.
- `clear-shortcut`: The privacy note only names the menu for clearing history; it has no button. Is that enough? Proposal: Accept and reword.
- `settings-safety`: The Settings requirement says only display preferences are kept, saved so two tabs cannot corrupt them; there are more settings now, some stored per browser. Reword? (GPT: the two-tabs promise needs proof for the server-side ones before it is restated.) Proposal: List the settings kept today and keep the two-tabs promise for the server-side file only.

### safety

- `schema-version-upload` (possible code defect): Uploading an actions file with a newer format version is only warned about, not refused. Should it be refused? Proposal: Refuse it (code change); keep the criterion.
- `terminal-lifetime`: A terminal shell now survives closing the last viewer and is closed only after 12 idle hours (48 for assistants), not 30 minutes. Is that the intended promise? Proposal: Accept 12 hours and reword the two criteria and the requirement.
- `launch-cancel` (possible code defect): A pending automatic launch is no longer cancelled by leaving the task page; it is dropped when the page closes, but switching directly from one task to another keeps it pending for up to 30 seconds. Should a task switch cancel it? Proposal: Yes: cancel on task change (code change), then keep the criterion.
- `resume-on-live` (possible code defect): An active task now offers Resume even while its terminal session is still running; the older criteria show Open terminal or no button there. A confirmation step stops the command from being typed blindly, but no requirement covers it. Is Resume on a live task intended? Proposal: Yes, and then add the confirmation step as a requirement; reword the three criteria (button hidden while an assistant work session runs).

### permission

- `claude-in-terminal`: The spec says the embedded terminal never starts Claude itself, but starting an assistant session does start it. Reword the promise? Proposal: Say: only an explicit assistant start launches Claude directly.
- `campaign-readonly`: The campaigns lane and one criterion say the app never writes a campaign's status, but 'Start campaign' does. Reword? Proposal: Say: read-only except starting a draft.
- `org-writes`: The organization requirement still says a lead's charter is editable and the only browser write; both are outdated. Reword? Proposal: Say what the browser can write today (assistant creation, skills, settings, shared documents).
- `countersign-gate` (possible code defect): The organization criterion says every browser write refuses an unknown assistant, but countersigning or rejecting a proposed decision does not check this. Add the check or narrow the sentence? Proposal: Add the check (code change).

### privacy

- `disabled-history` (possible code defect): With terminal history switched off (max bytes 0) the screen snapshot is still written and replayed. Should 'off' write nothing? Proposal: Yes: fix the code, keep the criterion.
- `clear-history` (possible code defect): 'Clear terminal history' deletes the log files but not the screen snapshot, so old content can reappear. Fix? Proposal: Yes: delete the snapshot too (code change).
- `snapshot-retention` (possible code defect): Terminal history is promised to be deleted after one day, but the screen snapshot that is replayed is never swept and stays until the task is deleted. Should the sweep delete it too? Proposal: Yes (code change); keep the criterion.

### behaviour

- `double-promote` (possible code defect): Promoting the same triage item a second time now returns the same task as success instead of a conflict. Intended? Proposal: Accept as safe to repeat and reword; confirm no duplicate task is wanted.
- `mail-retry`: Reminder mails are promised at most 3 tries per day, but the count restarts when you fix the mail settings. Reword? Proposal: Say the count restarts after the settings are fixed.

### tests

- `stale-e2e` (possible code defect): The end-to-end test named for the white-card look still asserts cards that no longer exist. Remove or rewrite it? Proposal: Rewrite it for rows in a code unit; the criterion stays until then.

### wording ready to apply (reviewers split)

- `lane-visibility`: The campaigns lane also shows when there are only draft or dismissed campaigns, while the criterion and requirement say it hides when all are complete. Reword? (Opus and GLM yes; GPT: observed rendering alone does not settle the intent.) Proposal: Apply it.

### format gate

- `test-pointers`: 22 criteria that only name test files are out of date (files moved or removed), but the finalization check treats any edit to them as a new behaviour sentence and rejects it. Should the check accept corrected test pointers? Proposal: Yes: let the shipwright check skip (T) lines, then apply the corrections recorded in this audit.

## Behaviour with no requirement

- Terminal history is replayed as one screen snapshot (cell state), not as a byte log.
- Automatic launch fires once and otherwise shows a banner to send the command by hand.
- The terminal shows reconnecting and reset banners.
- Copying from a terminal program reaches the clipboard through the program (OSC 52); only the requirement row mentions copying.

## Requirements

| Requirement | Verdict | Change and evidence |
|---|---|---|
| FR-01.01 | rewrite | "grouped by state (active / idle / done / failed)" -> "in three columns (Backlog / In Progress / Done)"; "A sidebar button creates a new Pipeline, Iterate, or Task." -> "The New button on the board creates a new Pipeline, Iterate, or Task." \| evidence: client/src/components/external/taskCardMenuModel.ts:27-29; client/src/pages/TaskBoardPage.tsx (CreateMenuSplitButton) |
| FR-01.02 | rewrite | "the session's conversation (readable chat with code and cleaned-up tool output) in the centre" -> "the task's terminal in the centre (the conversation is told in the Mission tab)" \| evidence: client/src/pages/TaskDetailPage.tsx:368-376 |
| FR-01.03 | rewrite | "so a customer's repository can be managed from the board without leaving a trace." -> "so a customer's repository can be managed from the board without leaving a trace. This per-project switch was then replaced: every project now keeps the Command Center's own files in the user's data folder unless **Keep Web UI data in the repo** is switched on, and the repository itself is not write-protected." \| evidence: client/src/components/wizard/ProjectWizard (Keep Web UI data in the repo); spec.md FR-01.03 central-data-default criterion |
| FR-01.04 | unsure | 'menu-style question can be dismissed' [Q:inbox-dismiss] |
| FR-01.05 | unsure | profile folder and sample commands [Q:diagnostics-content] |
| FR-01.06 | unsure | 'keeps only its own display preferences' (it keeps more settings now, partly on the server, partly per browser) [Q:settings-safety] |
| FR-01.10 | rewrite | "Clicking Launch / Resume / Relaunch runs" -> "Clicking Launch / Resume runs" \| evidence: client/src/components/external/mission/MissionTopRow.tsx:49-54; client/src/components/external/TaskDetailHeader/LaunchFailureRecovery.tsx:5-6 |
| FR-01.16 | rewrite | "Assembles the list of available actions for a project by layering the project's own custom actions over the built-in defaults." -> "Assembles the list of available actions for a project: the project's own actions file when there is one (it replaces the built-in catalog as a whole), otherwise the built-in defaults." \| evidence: server/src/core/project-actions-loader.ts:187-276 |
| FR-01.17 | keep |  |
| FR-01.27 | keep |  |
| FR-01.28 | rewrite, part unsure | "(a Transcript/Terminal toggle)" -> "(the Files & Terminal view)" \| evidence: client/src/hooks/useTaskDetailTabs.ts:4-6 \| unsure: 'never start Claude itself'; 'closed when the last viewer leaves / after 30 idle minutes' [Q:terminal-lifetime] |
| FR-01.29 | rewrite | "If the project's ignore file is missing the pastes folder," -> "For a project that keeps Web UI data in its repository, if the ignore file is missing the pastes folder," \| evidence: server/src/terminal/routes.ts:411-413 |
| FR-01.30 | keep |  |
| FR-01.31 | keep |  |
| FR-01.33 | rewrite, part unsure | "plus a one-click Copy-launch button for the next step." -> "plus a Launch button for the next step that asks for confirmation first." \| evidence: client/src/components/external/CampaignStepLaunchButton.tsx:1-16 \| unsure: 'read-only lane' (one write: a draft campaign is started); 'hides itself when every campaign is finished or none exist' (drafts and dismissed ones keep it) [Q:campaign-readonly, lane-visibility] |
| FR-01.35 | rewrite | "with other tricky content (tables, inline HTML" -> "with other tricky content (inline HTML" \| evidence: client/src/lib/markdownTiptap.ts:135-152 |
| FR-01.37 | keep |  |
| FR-01.38 | skipped (open PR) | an open mobile-app pull request changes this row |
| FR-01.43 | keep |  |
| FR-01.45 | keep |  |
| FR-01.47 | keep |  |
| FR-01.48 | keep |  |
| FR-01.49 | keep |  |
| FR-01.50 | keep |  |
| FR-01.51 | keep |  |
| FR-01.59 | keep |  |
| FR-01.64 | keep |  |
| FR-01.65 | keep |  |
| FR-01.66 | rewrite | "where things stand (Spec / Build / Test / Finalize)" -> "where things stand (Analyze / Spec / Build / Test / Finalize / Merge)"; "the right opens artifacts on click." -> "the right is an info sidebar whose Viewer tabs open artifacts on click."; "On small screens those same panels become three equal one-at-a-time destinations, and selecting an artifact opens its detail automatically." -> "On a narrow tablet they become three one-at-a-time destinations (Overview / Activity / Info); on a phone the task's Mission tab shows where things stand and the activity feed, and its Info tab shows the summary and artifact links above the sidebar; opening a document switches to Info." \| evidence: client/src/lib/stage-derivation.ts:52; client/src/components/external/mission/MissionBody.tsx:141-149,208-214; client/src/components/external/mission/PhoneInfoHead.tsx:60 |
| FR-01.70 | rewrite | "read and update a handful of organization files (a lead's conventions doc and charter, the shared org chart, the decision log, and per-lead usage)" -> "read a handful of organization files (charters, the org chart, the decision log, per-lead usage) and update the shared organization documents, never a lead's charter,"; "fault-on-duplicate-sessionId" -> "fault on a duplicate session id" \| evidence: server/src/external/org/file-write.ts:36-40,123 |
| FR-01.71 | unsure | 'charter (editable)' and 'the only browser write is a lead's own charter' [Q:org-writes] |
| FR-01.72 | rewrite | "A fourth Inbox row kind for" -> "An Inbox row kind for"; "Unlike the other three kinds," -> "Unlike a question detected in a session," \| evidence: client/src/pages/inbox (row kinds now include phase gates and reminders) |
| FR-01.73 | keep |  |
| FR-01.74 | rewrite | "once a task is created its runtime is fixed." -> "once a task has been launched its runtime is fixed." \| evidence: server/src/external/tasks/patch.ts:250-262 |
| FR-01.75 | keep |  |
| FR-01.76 | keep |  |
| FR-01.77 | keep |  |
| FR-01.78 | keep |  |
| FR-01.79 | keep |  |
| FR-01.80 | keep |  |
| FR-01.81 | keep |  |
| FR-01.82 | keep |  |

Also changed: the Scenario paths note on SCN-11 (the skill editor exists, FR-01.81) and its path.

## Criteria


### FR-01.01

| # | Line | Starts with | Verdict | Change and evidence |
|---|---|---|---|---|
| 1 | 259 | (E) Given the user has at least one registered project with  | keep |  |
| 2 | 260 | (E) (iterate-2026-05-14 lead-foundation-task-schema) Giv | keep |  |
| 3 | 261 | (E) (iterate-2026-05-15-taskcard-project-pill, ADR-105)  | keep |  |
| 4 | 262 | (E) (iterate-2026-05-17-move-to-backlog) Given a task is | keep |  |
| 5 | 263 | (E) (iterate-2026-05-17-move-to-backlog) Given a draft | keep |  |
| 6 | 264 | (E) (iterate-2026-05-31-reopen-done-task) Given a task i | keep |  |
| 7 | 265 | (E) (iterate-2026-11-29-1-board-whose-session, MODIFY; was | keep |  |
| 8 | 266 | (E) (iterate-2026-06-23-board-drag-done-reopen — MODIFY bo | keep |  |
| 9 | 267 | (E) (iterate-2026-11-29-1-board-whose-session, AS-3) Giv | keep |  |
| 10 | 268 | (E) (iterate-2026-11-29-1-board-whose-session, AS-3) Giv | keep |  |
| 11 | 269 | (E) (iterate-2026-11-29-1-board-whose-session, AS-3) Giv | keep |  |
| 12 | 270 | (E) (iterate-2026-12-08-2-board-desk) Given the filter f | keep |  |

### FR-01.02

| # | Line | Starts with | Verdict | Change and evidence |
|---|---|---|---|---|
| 1 | 273 | (E) (iterate-2026-08-02-mobile-work-mode) Given Task Det | rewrite | on a phone, and wherever the four task tabs are used, the description is shown in the Info view and the task state sits on the title row (FR-01.38 (AN)). Evidence: spec.md FR-01.38 (AN); client/src/components/external/PhoneTaskTabs.tsx:15-20 |
| 2 | 274 | (E) (iterate-2026-08-02-mobile-work-mode) Given Files  | keep |  |
| 3 | 275 | (E) (iterate-2026-08-13-mission-mobile-visual) Given Fil | remove | replaced by the task tabs of FR-01.38 (Mission, Terminal, Files, Info on a phone; three panes on wider screens). Evidence: client/src/components/external/PhoneTaskTabs.tsx:15-20; spec.md FR-01.38 first and (H) criteria |
| 4 | 276 | (E) (iterate-2026-05-04, ADR-068-A1) Given the user land | unsure | [Q:resume-on-live] |
| 5 | 277 | (E) Given a task exists with a JSONL on disk, when the user  | rewrite | the transcript is shown in the Mission tab, not in the centre pane, which shows the terminal. Evidence: client/src/pages/TaskDetailPage.tsx:348-376; client/src/hooks/useTaskDetailTabs.ts:22-23 |
| 6 | 278 | (E) Given a tool-heavy session whose visible window contains | remove | the bubble transcript is no longer shown anywhere in the app (retired by iterate-2026-08-13-mission-mobile-visual), so this situation cannot occur. Evidence: client/src/pages/TaskDetailPage.tsx:368-376; no production import of BubbleTranscript |
| 7 | 279 | (E) Given a virtualized BubbleTranscript (visible.length ≥ 2 | remove | the virtualized bubble transcript is no longer shown anywhere in the app, so this situation cannot occur. Evidence: client/src/pages/TaskDetailPage.tsx:368-376 |
| 8 | 280 | (E) Given a TaskDetail mounts, when the user toggles between | rewrite | the Transcript view is gone. The two views are Mission and Files & Terminal, remembered per browser in `webui:task-detail-mission-tab`; switching still keeps the terminal and its WebSocket alive, and the terminal is still lazy-loaded. Evidence: client/src/hooks/useTaskDetailTabs.ts:18; client/src/pages/TaskDetailPage.tsx:38,357-360 |
| 9 | 281 | (E) (iterate-2026-05-18-inbox-terminal-prompts) Given th | rewrite | clicking an Inbox entry now opens its details first; the Open task button there carries `{ focusTerminal: true }` (not for a lead question). Evidence: client/src/pages/inbox/InboxCard.tsx:78; client/src/pages/inbox/InboxDetailDialog.tsx:114-117 |
| 10 | 282 | (E) (iterate-2026-11-18-smartviewer-md-relative-images, MO | keep |  |
| 11 | 283 | (E) (iterate-2026-11-18-smartviewer-html-anchor-nav, MODIF | keep |  |

### FR-01.03

| # | Line | Starts with | Verdict | Change and evidence |
|---|---|---|---|---|
| 1 | 286 | (E) (iterate-2026-10-30-central-data-default, supersedes i | keep |  |
| 2 | 287 | (E) Given the user fills the wizard with a valid project pat | keep |  |
| 3 | 288 | (E) (iterate-2026-05-13-dynamic-stack-profiles, ADR-NNN) | keep |  |
| 4 | 290 | (E) (iterate-2026-12-04-webui-config-new-place, ADD) Giv | keep |  |

### FR-01.04

| # | Line | Starts with | Verdict | Change and evidence |
|---|---|---|---|---|
| 1 | 293 | (E) Given a task has emitted an AskUserQuestion that the use | unsure | [Q:inbox-dismiss] |
| 2 | 294 | (E) (iterate-2026-05-15-inbox-awaiting-user) Given a ses | keep |  |
| 3 | 295 | (E) (iterate-2026-05-15-inbox-awaiting-user) Given a te | keep |  |
| 4 | 296 | (E) (iterate-2026-05-15-inbox-awaiting-user) Given a ses | keep |  |
| 5 | 297 | (E) (iterate-2026-05-18-inbox-terminal-prompts) Given a  | rewrite | the entry offers no answer controls; it does offer navigation (open the task, answer in the terminal). Evidence: client/src/pages/inbox/InboxRow.tsx:41-63 |
| 6 | 298 | (E) (iterate-2026-10-29-inbox-guided-phase-questions) Gi | keep |  |
| 7 | 299 | (E) (iterate-2026-05-18-inbox-terminal-prompts) Given an | rewrite | clicking an entry opens its details; the Open task button there carries `{ focusTerminal: true }` (not for a lead question). Evidence: client/src/pages/inbox/InboxDetailDialog.tsx:114-117 |
| 8 | 300 | (E) (iterate-2026-05-30-pr-card-status) Given the transc | unsure | [Q:pr-pill] |
| 9 | 301 | (E) (iterate-2026-05-30-smartviewer-render-ux) Given a m | keep |  |
| 10 | 302 | (E) (iterate-2026-06-03-smartviewer-video-view) Given a  | keep |  |
| 11 | 303 | (E) (iterate-2026-10-23-terminal-smartviewer-html-view)  | keep |  |
| 12 | 304 | (E) (iterate-2026-11-02-smartviewer-html-images) Given a | keep |  |
| 13 | 305 | (E) (iterate-2026-11-13-inbox-html-baseline) Given the u | rewrite | each project is one dark card with its colour as a bar and a header, holding one compact row per entry; folding and reordering are unchanged. Evidence: client/src/pages/inbox/InboxProjectSection.tsx:2-9 |

### FR-01.05

| # | Line | Starts with | Verdict | Change and evidence |
|---|---|---|---|---|
| 1 | 308 | (E) Given a Claude CLI is on PATH, when the user opens /dia | unsure | [Q:diagnostics-content] |
| 2 | 309 | (F) (iterate-2026-09-05-nav-collapse-and-version-badges) | keep |  |

### FR-01.06

| # | Line | Starts with | Verdict | Change and evidence |
|---|---|---|---|---|
| 1 | 312 | (E) Given the user opens /settings, when they change a UI  | keep |  |

### FR-01.07

| # | Line | Starts with | Verdict | Change and evidence |
|---|---|---|---|---|
| 1 | 315 | (E) Given the server is up, when a client GETs /api/health | keep |  |

### FR-01.08

| # | Line | Starts with | Verdict | Change and evidence |
|---|---|---|---|---|
| 1 | 318 | (E) Given a POST with a valid title and projectId, when the  | keep |  |
| 2 | 319 | (E) (iterate-2026-05-14 lead-foundation-task-schema, widen | keep |  |
| 3 | 320 | (E) (iterate-2026-08-16-v1-lead-fields-tag-filter) Given | keep |  |
| 4 | 321 | (E) (iterate-2026-08-16-v1-lead-fields-tag-filter) Given | keep |  |
| 5 | 322 | (E) (iterate-2026-05-14) Given an existing on-disk sdk- | keep |  |
| 6 | 323 | (E) (iterate-2026-05-18-edit-task-dialog) Given a POST b | keep |  |
| 7 | 324 | (E) (iterate-2026-08-13-task-description-length-cap) Giv | keep |  |
| 8 | 325 | (E) (iterate-2026-11-30-task-cwd-project-path) Given a r | keep |  |
| 9 | 326 | (T) creates a task in draft state with a fresh UUID — core/ | keep |  |
| 10 | 327 | (T) list returns tasks newest-first — core/sdk-sessions-sto | keep |  |
| 11 | 328 | (T) persists state and loads it back intact — core/sdk-sess | keep |  |

### FR-01.09

| # | Line | Starts with | Verdict | Change and evidence |
|---|---|---|---|---|
| 1 | 331 | (E) Given a task exists, when the client PATCHes a new title | keep |  |
| 2 | 332 | (E) (iterate-2026-05-18-edit-task-dialog) Given a never- | keep |  |
| 3 | 333 | (E) (iterate-2026-05-18-edit-task-dialog) Given a task t | keep |  |
| 4 | 334 | (E) (iterate-2026-08-13-task-description-length-cap) Giv | keep |  |
| 5 | 335 | (E) (iterate-2026-08-16-v1-lead-fields-tag-filter) Given | keep |  |
| 6 | 336 | (T) patch updates only the given fields — core/sdk-sessions | keep |  |
| 7 | 337 | (T) delete removes the task — core/sdk-sessions-store.test. | keep |  |
| 8 | 338 | (T) real proper-lockfile serializes two parallel rename+pers | keep |  |

### FR-01.10

| # | Line | Starts with | Verdict | Change and evidence |
|---|---|---|---|---|
| 1 | 341 | (E) Given a task with a valid actionId, when the client POST | keep |  |
| 2 | 342 | (E) Given the user clicks the launch CTA in TaskDetail, wh | keep |  |
| 3 | 343 | (E) Given the user clicks the Launch (or Resume / Relau | rewrite | the readiness wait is 250 ms of quiet after first output, or 1.5 s with no output at all, and gives up after 15 s (not 3 s); there is no Relaunch button any more, and a failed launch offers Retry or Resume in its recovery panel. Evidence: client/src/components/terminal/useAutoLaunch.ts:25-27; client/src/components/external/TaskDetailHeader/LaunchFailureRecovery.tsx:5-6 |
| 4 | 344 | (E) Given a Launch click triggers a pending auto-launch, w | unsure | [Q:launch-cancel] |
| 5 | 345 | (E) Given a Launch click is in flight (launchMut.isLoadin | keep |  |
| 6 | 346 | (E) Given the click is on a Resume CTA (state=active\|idle, | unsure | [Q:resume-on-live] |
| 7 | 347 | (E) Given a Launch (or Resume) is about to inject, when  | unsure | [Q:about-to-run] |
| 8 | 348 | (E) (iterate-2026-05-14 lead-foundation-task-schema, amend | keep |  |
| 9 | 349 | (T) emits three shell forms with session-id + cwd — core/la | keep |  |
| 10 | 350 | (T) preserves embedded spaces in PowerShell single-quoted ar | keep |  |
| 11 | 351 | (T) preserves embedded spaces in cmd.exe double-quoted args  | keep |  |
| 12 | 352 | (T) converts path separators to forward slashes for POSIX fo | keep |  |
| 13 | 353 | (E) (iterate-2026-12-01-4a1-start-route) Given Leadwrigh | keep |  |
| 14 | 359 | (E) (iterate-2026-12-01-4a1-start-route) Given the start | keep |  |
| 15 | 365 | (E) (iterate-2026-12-01-4a1-start-route) Given Leadwrigh | keep |  |
| 16 | 371 | (E) (iterate-2026-12-01-4a1-start-route) Given the assis | keep |  |
| 17 | 376 | (E) (iterate-2026-12-01-4a1-start-route) Given an assist | keep |  |
| 18 | 386 | (E) (iterate-2026-12-01-4a1-start-route) Given a task cl | keep |  |
| 19 | 391 | (E) (iterate-2026-12-01-4a2-launch-once-liveness) Given  | keep |  |
| 20 | 395 | (E) (iterate-2026-12-01-4a2-launch-once-liveness) Given  | keep |  |
| 21 | 399 | (E) (iterate-2026-12-01-4a2-launch-once-liveness) Given  | keep |  |
| 22 | 404 | (E) (iterate-2026-12-01-4a2-launch-once-liveness) Given  | keep |  |
| 23 | 411 | (E) (iterate-2026-12-01-4a2-launch-once-liveness) Given  | keep |  |
| 24 | 416 | (E) (iterate-2026-12-01-4a2-launch-once-liveness) Given  | keep |  |
| 25 | 421 | (E) (iterate-2026-12-01-4a2-launch-once-liveness) Given  | keep |  |
| 26 | 425 | (E) (iterate-2026-12-02-11-answer-route) Given one of Le | keep |  |
| 27 | 431 | (E) (iterate-2026-12-02-11-answer-route) Given the watch | keep |  |
| 28 | 437 | (E) (iterate-2026-12-02-11-answer-route) Given a watched | keep |  |

### FR-01.11

| # | Line | Starts with | Verdict | Change and evidence |
|---|---|---|---|---|
| 1 | 444 | (E) Given a completed task, when the client POSTs /fork, t | keep |  |
| 2 | 445 | (T) appends --resume when resume=true — core/launcher.tes | keep |  |
| 3 | 446 | (T) OMITS --session-id on plain resume (CLI 2.1+ rejects t | keep |  |
| 4 | 447 | (T) KEEPS --session-id on fork (--fork-session is the re | keep |  |
| 5 | 448 | (T) appends --resume <parent> --fork-session when fork=tru | keep |  |
| 6 | 449 | (T) throws when fork=true but parentSessionUuid is missing — | keep |  |

### FR-01.12

| # | Line | Starts with | Verdict | Change and evidence |
|---|---|---|---|---|
| 1 | 452 | (E) Given a JSONL with N bytes, when the client GETs with fr | keep |  |
| 2 | 453 | (E) (iterate-2026-05-08 v0.8.7 AC-1) Given a new-plain | rewrite | the same rule now also covers Codex tasks that do not run through Codextender. Evidence: server/src/external/transcript/routes.ts:109 |
| 3 | 454 | (T) finds the JSONL by filename match — core/session-watche | keep |  |
| 4 | 455 | (T) returns status=missing when no JSONL yet — core/session | keep |  |
| 5 | 456 | (T) returns chunk ending on \n boundary — core/session-wa | keep |  |
| 6 | 457 | (T) reads only from fromByte onwards — core/session-watcher | keep |  |
| 7 | 458 | (T) detects rotation when fingerprint mismatch + size shrank | keep |  |

### FR-01.13

| # | Line | Starts with | Verdict | Change and evidence |
|---|---|---|---|---|
| 1 | 461 | (E) Given multiple tasks with at least one with an open AskU | keep |  |
| 2 | 462 | (E) (iterate-2026-05-15-inbox-awaiting-user) Given a ses | keep |  |
| 3 | 463 | (E) (iterate-2026-05-18-inbox-terminal-prompts) Given a  | keep |  |

### FR-01.14

| # | Line | Starts with | Verdict | Change and evidence |
|---|---|---|---|---|
| 1 | 466 | (E) Given a pending inbox row, when the client POSTs /dismi | keep |  |

### FR-01.15

| # | Line | Starts with | Verdict | Change and evidence |
|---|---|---|---|---|
| 1 | 469 | (E) Given an active task, when the client POSTs /close, th | rewrite | the persisted state is `done` (there is no `completed` state). Evidence: server/src/external/tasks/lifecycle.ts:48 |

### FR-01.16

| # | Line | Starts with | Verdict | Change and evidence |
|---|---|---|---|---|
| 1 | 472 | (E) Given a project with a .shipwright-webui/actions.json  | rewrite | there is no merge: a project's own actions file replaces the bundled catalog as a whole; without a readable file the bundled default is served. Evidence: server/src/core/project-actions-loader.ts:187-276 |
| 2 | 473 | (E) (iterate-2026-08-10-model-tier-start-overrides, MODIFY | keep |  |
| 3 | 474 | (E) (iterate-2026-09-19-codex-reviewer-fields, MODIFY) G | rewrite | the Implementation model field was removed (iterate-2026-09-26-codex-model-field-removal, FR-01.74); only the Plan review and Review fields remain, and they are disabled under Codextender. Evidence: spec.md FR-01.74 Codextender bullet; client/src/components/external/NewIssueModal/CodexModelOverrideFields.tsx:5 |
| 4 | 475 | (E) (iterate-2026-09-19-codex-model-catalog, MODIFY) Giv | rewrite | there are two Codex model fields (Plan review, Review), not three. Evidence: client/src/components/external/NewIssueModal/CodexModelOverrideFields.tsx:5 |
| 5 | 476 | (E) (iterate-2026-05-14 lead-foundation-task-schema) Giv | keep |  |
| 6 | 477 | (E) (iterate-2026-05-14) Given NewIssueModal opens for | rewrite | domain is a picker (free text only when the domain list cannot be read), tags are a chip input, and none of these fields show on a machine without a Leadwright organization. Evidence: client/src/components/external/NewIssueModal/LeadwrightFields.tsx:60-140 |

### FR-01.17

| # | Line | Starts with | Verdict | Change and evidence |
|---|---|---|---|---|
| 1 | 480 | (E) Given a project whose profile has both stack.frontend  | keep |  |
| 2 | 481 | (T) tokenizes 'npm run dev' into ['npm', 'run', 'dev'] — | keep |  |
| 3 | 482 | (T) rejects commands containing && / \| / ; (shell oper | keep |  |
| 4 | 483 | (T) spawns with shell:false + pre-tokenized argv, resolves | keep |  |
| 5 | 484 | (T) returns cached entry on second call (idempotent, no re-s | keep |  |
| 6 | 485 | (T) re-spawns after the child exits (purges cache) — core/p | keep |  |
| 7 | 486 | (T) throws PreviewProfileInvalidError on a pipeline command  | keep |  |

### FR-01.18

| # | Line | Starts with | Verdict | Change and evidence |
|---|---|---|---|---|
| 1 | 489 | (E) Given a project with a v2 run-config, when the client GE | rewrite | the response is the parsed config with `readyToLaunchTasks` and `diagnostics`; a transient read error serves the last good result and says so in `diagnostics`, not in a header. Evidence: server/src/external/run-config/routes.ts:55-68; server/src/core/run-config-reader.ts:69-95 |
| 2 | 490 | (T) returns missing when file is absent — core/run-config-r | keep |  |
| 3 | 491 | (T) returns invalid when stat throws an unexpected error —  | keep |  |
| 4 | 492 | (T) returns v1_legacy when schemaVersion is missing or === 1 | keep |  |
| 5 | 493 | (T) treats schemaVersion "2" (string) as not 2 — guard aga | keep |  |
| 6 | 494 | (T) parses the bundled fixture cleanly with no dropped rows  | keep |  |

### FR-01.19

| # | Line | Starts with | Verdict | Change and evidence |
|---|---|---|---|---|
| 1 | 497 | (E) Given a project root, when the client GETs /tree?path=s | rewrite | ignored entries are returned too, each flagged `ignored`; the client shows them muted and can hide them (off by default). Evidence: server/src/external/tree/routes.ts:93-105; client/src/hooks/useHideIgnored.ts:7 |
| 2 | 498 | (T) happy path — normal relative file path resolves to absol | keep |  |
| 3 | 499 | (T) rejects plain .. segment with traversal — core/path-g | keep |  |
| 4 | 500 | (T) rejects null byte injection — core/path-guard.test.ts | keep |  |
| 5 | 501 | (T) rejects embedded .. after normal prefix — core/path-g | keep |  |
| 6 | 502 | (T) rejects absolute POSIX path input — core/path-guard.tes | keep |  |
| 7 | 503 | (T) rejects absolute Windows path input (drive letter) — co | keep |  |

### FR-01.20

| # | Line | Starts with | Verdict | Change and evidence |
|---|---|---|---|---|
| 1 | 506 | (E) Given a path under the project root, when the client GET | keep |  |

### FR-01.21

| # | Line | Starts with | Verdict | Change and evidence |
|---|---|---|---|---|
| 1 | 509 | (E) Given a project without a .shipwright-webui/actions.jso | rewrite | the file is created in the project's data folder (in the repository only for a project that keeps Web UI data there). No new actions file is written while one already exists in the location the app reads it from, which includes a left-over copy in the project's other data location: the repository for a normal project, the central folder for a project that keeps data in the repository. Evidence: server/src/external/actions/stub.ts:41-47; server/src/core/project-data-dir.ts:52-67 |

### FR-01.22

| # | Line | Starts with | Verdict | Change and evidence |
|---|---|---|---|---|
| 1 | 512 | (E) Given a server with a Claude CLI on PATH, when the clien | unsure | [Q:diagnostics-content] |

### FR-01.23

| # | Line | Starts with | Verdict | Change and evidence |
|---|---|---|---|---|
| 1 | 515 | (E) Given the bundled profiles dir, when the client GETs /a | rewrite | each entry carries name, label and description; there is no dev-server field. Evidence: server/src/routes/profiles.ts:75-79 |

### FR-01.24

| # | Line | Starts with | Verdict | Change and evidence |
|---|---|---|---|---|
| 1 | 518 | (E) Given a valid project path, when the client POSTs, then  | keep |  |
| 2 | 519 | (E) Given a successful POST /api/projects, when the projec | rewrite | the workspace file is written to the project's data folder; only a project that keeps Web UI data in its repository gets it under `.shipwright-webui/` with the relative `..` folder, otherwise it names the repository's absolute path. Evidence: server/src/routes/projects.ts:100-116 |
| 3 | 520 | (E) Given a pre-existing .code-workspace at the target pat | keep |  |
| 4 | 521 | (E) Given a PATCH that renames a project, when the client su | keep |  |

### FR-01.25

| # | Line | Starts with | Verdict | Change and evidence |
|---|---|---|---|---|
| 1 | 524 | (E) Given an existing project, when the client PATCHes a new | keep |  |
| 2 | 525 | (E) (iterate-2026-07-06-project-delete-cascades-tasks) G | keep |  |
| 3 | 526 | (E) Given a project id that is unknown, when the client DEL | keep |  |

### FR-01.26

| # | Line | Starts with | Verdict | Change and evidence |
|---|---|---|---|---|
| 1 | 529 | (E) Given a valid settings payload, when the client PUTs, th | rewrite | the payload is merged into the stored settings; keys it does not name are kept. Evidence: server/src/routes/settings.ts:70-92 |

### FR-01.27

| # | Line | Starts with | Verdict | Change and evidence |
|---|---|---|---|---|
| 1 | 532 | Given a registered project, when the user opens Settings → | keep |  |
| 2 | 533 | Given a valid actions.json file (≤256 KB, JSON-parseable,  | rewrite | the file is written to the project's data folder (`<repo>/.shipwright-webui/` only for a project that keeps Web UI data in the repository). Evidence: server/src/core/project-data-dir.ts:41-45; spec.md FR-01.03 central-data-default |
| 3 | 534 | Given a malformed file (parse error, schema error, or unsupp | unsure | [Q:schema-version-upload] |
| 4 | 535 | Given a project currently using a custom .shipwright-webui/ | rewrite | reset removes the file from the project's data folder and also a left-over copy in the repository. Evidence: server/src/external/actions/upload-delete.ts:44-52 |
| 5 | 536 | Given the project path is missing or the project id is unkno | keep |  |

### FR-01.28

| # | Line | Starts with | Verdict | Change and evidence |
|---|---|---|---|---|
| 1 | 539 | (E) (iterate-2026-08-02-mobile-work-mode) Given a phone  | rewrite | on a phone the full-screen control is the Expand button at the end of the task tab bar, not a button floating over the terminal. Evidence: client/src/components/external/PhoneTaskTabs.tsx:45; client/src/pages/TaskDetailPage.tsx:378-385 |
| 2 | 540 | (E) (iterate-2026-08-02-mobile-work-mode) Given the touc | keep |  |
| 3 | 541 | (E) Given a registered task, when the client opens GET /api | keep |  |
| 4 | 542 | (E) Given an active pty + WS connection, when the WS sends  | keep |  |
| 5 | 543 | (E) (iterate-2026-08-24-terminal-readonly-scroll-copy) G | keep |  |
| 6 | 544 | (E) Given an active pty + WS connection, when the WS sends  | keep |  |
| 7 | 545 | (E) Given a pty exists, when the LAST WS connection closes,  | unsure | [Q:terminal-lifetime] |
| 8 | 546 | (E) Given the spawn target is a basename outside the whiteli | unsure | [Q:claude-in-terminal] |
| 9 | 547 | (E) (iterate-2026-05-04, ADR-068-A1) Given a task is cre | rewrite | each chunk is written with a synchronous append to the file; there is no per-task WriteStream. Evidence: server/src/terminal/scrollback-store.ts:170-199 |
| 10 | 548 | (E) Given cumulative-bytes exceeds SHIPWRIGHT_TERMINAL_SCRO | rewrite | with synchronous appends there is no stream to drain or reopen; rotation still renames the file and flushes what arrived meanwhile. Evidence: server/src/terminal/scrollback-store.ts:38-39,116 |
| 11 | 549 | (E) Given a fresh WS attach with scrollback present on disk, | rewrite | the chunked replay is retired. On attach the server subscribes with a live buffer, sends `ready`, pauses, sends one `replay_snapshot` of the terminal screen state if one exists (none otherwise), flushes the buffer and resumes. Evidence: server/src/terminal/ws-upgrade-handler.ts:482-600 |
| 12 | 550 | (E) Given SHIPWRIGHT_TERMINAL_SCROLLBACK_MAX_BYTES === 0 ( | unsure | [Q:disabled-history] |
| 13 | 551 | (E) Given the user clicks Stop session in TaskDetailHeader | rewrite | the action is Stop terminal session in the ⋯ menu; a later attach restores the screen from the snapshot, with no separator banner. Evidence: client/src/components/external/TaskDetailHeader/headerMenuModel.ts:66; server/src/terminal/routes.ts:248 |
| 14 | 552 | (E) Given the user clicks Clear history in the ... overf | unsure | [Q:clear-history] |
| 15 | 553 | (E) Given the server boots OR 24 hours elapse, when the peri | unsure | [Q:snapshot-retention] |
| 16 | 554 | (E) Given a malicious actor swaps <scrollback-dir>/<taskId> | keep |  |
| 17 | 555 | (E) Given graceful server shutdown (SIGINT / SIGTERM / proce | rewrite | shutdown waits at most 2 s; there are no write streams left to drain because appends are synchronous. Evidence: server/src/index.ts:835 |
| 18 | 556 | (E) Given the Terminal tab is open on a task with scrollback | unsure | [Q:clear-shortcut] |
| 19 | 557 | (E) (iterate-2026-05-06 v0.8.2 AC-7) Given a task in do | rewrite | history is the one stored `replay_snapshot` (if any), not a chunked sequence. Evidence: server/src/terminal/ws-upgrade-handler.ts:290-310 |
| 20 | 558 | (E) (iterate-2026-05-06 v0.8.2 AC-8) Given a task with n | keep |  |
| 21 | 559 | (E) (iterate-2026-05-06 v0.8.2 AC-9) Given the embedded- | keep |  |
| 22 | 560 | (E) (iterate-2026-05-06 v0.8.2 AC-1) Given the user open | keep |  |
| 23 | 561 | (E) (iterate-2026-05-08 v0.8.5 AC-3) Given a replay_sta | rewrite | there is no `replay_start`; the client calls `term.reset()` before it writes the snapshot. Evidence: client/src/components/terminal/useReplayDrainGate.ts:212 |
| 24 | 562 | (E) (iterate-2026-05-08 v0.8.5 AC-4) Given a task in aw | rewrite | the same immediate change to `active` now also applies to Codex tasks that do not run through Codextender, whatever their action (ADR-309). Evidence: server/src/terminal/ws-upgrade-handler.ts:468-479 |
| 25 | 563 | (E) (iterate-2026-05-08 v0.8.5 AC-6) Given a task in aw | unsure | [Q:resume-on-live] |
| 26 | 564 | (E) (iterate-2026-05-07 v0.8.3 AC-2 — superseded by v0.8.5 | rewrite | the wrapper is `bg-[#1a1a1a] p-2` without rounded corners, and the banners meet its edges squarely. Evidence: client/src/components/terminal/EmbeddedTerminal.tsx:271 |
| 27 | 565 | (E) (iterate-2026-05-07 v0.8.3 AC-3) Given the privacy d | rewrite | the shell-prompt paste path is the project's data folder, or `<task.cwd>/.shipwright-webui/pastes/` only for a project that keeps Web UI data in the repository. Evidence: server/src/terminal/data-target.ts:14-27 |
| 28 | 566 | (E) (iterate-2026-05-08 v0.8.7 AC-2) Given a live pty en | unsure | [Q:terminal-lifetime] |
| 29 | 567 | (E) (iterate-2026-05-08 v0.8.7 AC-3) Given a scrollback  | remove | the chunked replay and its banner collapsing are gone; replay is one screen snapshot. Evidence: server/src/terminal/ws-upgrade-handler.ts:290-296 |
| 30 | 568 | (E) (iterate-2026-05-08 v0.8.7 AC-4) Given the EmbeddedT | remove | the ended-sessions footer was driven by the retired chunked replay and no longer exists. Evidence: no `beendete` string in client/src; server/src/terminal/ws-upgrade-handler.ts:290-296 |
| 31 | 569 | (E) (iterate-2026-05-09 v0.8.9 AC-1) Given the EmbeddedT | remove | there is no `replay_end` any more. Evidence: server/src/terminal/ws-upgrade-handler.ts:290-296 |
| 32 | 570 | (E) (iterate-2026-05-11 v0.9.2 AC-1 / ADR-084) Given the | keep |  |
| 33 | 571 | (E) (iterate-2026-05-11 v0.9.2 AC-2 / ADR-084) Given Emb | rewrite | xterm is now on major version 6. Evidence: client/package.json:50 |
| 34 | 572 | (E) (iterate-2026-05-11 v0.9.3 AC-1 / ADR-085) Given a  | keep |  |
| 35 | 573 | (E) (iterate-2026-05-11 v0.9.4 AC-1 / ADR-086) Given a t | remove | the chunked replay it switched off for plain sessions was removed altogether; every session gets the snapshot. Evidence: server/src/terminal/ws-upgrade-handler.ts:291-296 |
| 36 | 574 | (E) (iterate-2026-05-18, terminal-copy-paste) Given the  | rewrite | the Command Center no longer copies itself: Ctrl+C and Ctrl+Insert always go to the terminal program, and copying happens through the program's own clipboard write (OSC 52), which is relayed to your clipboard; a request to read the clipboard is refused (ADR-229). Evidence: client/src/components/terminal/terminal-clipboard.ts:4-10; client/src/components/terminal/terminal-osc52.ts:14-20 |
| 37 | 575 | (E) (iterate-2026-05-18, terminal-copy-paste) Given the  | rewrite | Ctrl+V and Shift+Insert first upload an image from the clipboard if there is one, else paste its text; Alt+V uploads an image too and otherwise reaches the terminal program (iterate-2026-10-10-terminal-image-paste-keyboard). Evidence: client/src/components/terminal/terminal-clipboard.ts:18-27 |
| 38 | 576 | (E) (iterate-2026-05-23, terminal-selection-uxd) Given t | keep |  |
| 39 | 577 | (E) (iterate-2026-05-23, terminal-selection-uxd) Given t | remove | copy-on-selection was removed on purpose (ADR-229, iterate-2026-07-07-terminal-osc52-clipboard). Evidence: .shipwright/agent_docs/decision_log.md:3460 (ADR-229) |
| 40 | 578 | (E) (iterate-2026-05-23, terminal-selection-uxd) Given a | remove | copy-on-selection was removed on purpose (ADR-229). Evidence: .shipwright/agent_docs/decision_log.md:3460 (ADR-229) |
| 41 | 579 | (E) (iterate-2026-05-23, terminal-selection-uxd) Given x | remove | the mouse-mode hint badge was removed on purpose (ADR-229). Evidence: .shipwright/agent_docs/decision_log.md:3460 (ADR-229) |
| 42 | 580 | (E) (iterate-2026-05-23, terminal-selection-uxd, empirical | remove | the auto-copy pipeline it describes was removed (ADR-229) and the named spec file no longer exists. Evidence: .shipwright/agent_docs/decision_log.md:3460 (ADR-229) |
| 43 | 581 | (E) (iterate-2026-05-23, terminal-tab-autofocus) Given t | rewrite | the trigger is the terminal view becoming active (for example switching from Mission to Files & Terminal); there is no Transcript tab. Evidence: client/src/components/terminal/useTerminalShellEffects.ts:101-122 |
| 44 | 582 | (E) (iterate-2026-05-23, terminal-tab-autofocus, render-br | rewrite | the hidden-while-created case now arises from another view (for example Mission) being the remembered one, not a Transcript tab. Evidence: client/src/components/terminal/useTerminalShellEffects.ts:101-122; client/src/hooks/useTaskDetailTabs.ts:23 |
| 45 | 583 | (E) (iterate-2026-06-09, terminal-scroll-repaint) Given  | keep |  |
| 46 | 584 | (T) (iterate-2026-05-18) Chord classifier exhaustive tab | unsure | [Q:test-pointers] Spec line left unchanged (format gate). Intended rewrite: these suites cover paste chords; the copy chord was removed. Evidence: client/src/components/terminal/terminal-clipboard.ts:4-10 |
| 47 | 585 | (T) (iterate-2026-05-18) Component wiring — handler regi | unsure | [Q:test-pointers] Spec line left unchanged (format gate). Intended rewrite: there is no Ctrl+C copy or Copied notice any more. Evidence: client/src/components/terminal/terminal-clipboard.ts:4-10 |
| 48 | 586 | (T) (iterate-2026-05-18) Real-browser Ctrl+V multi-line  | unsure | [Q:test-pointers] Spec line left unchanged (format gate). Intended rewrite: the spec covers Ctrl+V, Shift+Insert and Ctrl+C reaching the program; there is no copy round-trip. Evidence: client/e2e/flows/terminal-copy-paste.spec.ts:86,132 |
| 49 | 587 | (T) shell-only whitelist + basename normalisation — server/ | keep |  |
| 50 | 588 | (T) idempotent ensure-or-create + writer/reader attach roles | keep |  |
| 51 | 589 | (T) drop-while-saturated backpressure with single-fire onBac | keep |  |
| 52 | 590 | (T) idle-timeout safety ceiling fires + activity resets it — | keep |  |
| 53 | 591 | (T) WebSocket happy path emits ready envelope — client/e2e/ | keep |  |
| 54 | 592 | (T) (iterate-2026-05-04) ScrollbackStore: 4-state rotati | keep |  |
| 55 | 593 | (T) (iterate-2026-05-04) Replay-on-attach end-to-end: pa | unsure | [Q:test-pointers] Spec line left unchanged (format gate). Intended rewrite: replay is a screen snapshot now: `server/src/terminal/pty-replay-attach-detach.test.ts`, `server/src/terminal/replay-snapshot.test.ts`. Evidence: server/src/terminal/replay-snapshot.test.ts:43; the named routes.replay.test.ts does not exist |
| 56 | 594 | (T) (iterate-2026-05-04) TTL sweep with active-task-awar | unsure | [Q:test-pointers] Spec line left unchanged (format gate). Intended rewrite: the sweep is covered by `server/src/terminal/scrollback-store.test.ts` and `server/src/terminal/scrollback-store-sweep-grouping.test.ts`. Evidence: server/src/terminal/scrollback-store-sweep-grouping.test.ts:72 |
| 57 | 595 | (T) (iterate-2026-05-04) Stop preserves history; Clear d | unsure | [Q:test-pointers] Spec line left unchanged (format gate). Intended rewrite: the file is `client/e2e/flows/74-auto-launch-disk-persistence.spec.ts`; it covers launch without clipboard, Stop keeping history, Clear history and its errors, and delete cleanup. Evidence: client/e2e/flows/74-auto-launch-disk-persistence.spec.ts:65,109 |
| 58 | 596 | (E) Given a file path printed in the embedded terminal (rela | keep |  |
| 59 | 597 | (E) Given a click on an outside-project path the session doe | keep |  |
| 60 | 598 | (E) Given web links in the terminal, when clicked with no mo | keep |  |
| 61 | 599 | (E) Given the path detection, wrapped and wide-character row | keep |  |
| 62 | 600 | (E) Given a web link, a project file, an evidenced and an un | keep |  |
| 63 | 601 | (E) (iterate-2026-11-29-s-spike-server-pty) Given the te | keep |  |
| 64 | 602 | (F) (iterate-2026-12-02-ws-cve-bump) Given the WebUI bac | keep |  |

### FR-01.29

| # | Line | Starts with | Verdict | Change and evidence |
|---|---|---|---|---|
| 1 | 605 | (E) Given a task with a valid cwd, when the client POSTs  | rewrite | the image is stored in the project's data folder under `pastes/` (`<cwd>/.shipwright-webui/pastes/` only for a project that keeps Web UI data in the repository), the response also carries `ptyWritten`, and the path is typed only when a viewer holds the writer slot. Evidence: server/src/terminal/routes.ts:370-398; server/src/terminal/data-target.ts:14-27 |
| 2 | 606 | (E) Given a non-image payload (text masquerading as image),  | keep |  |
| 3 | 607 | (E) Given a payload whose Content-Length exceeds 9 MiB, when | keep |  |
| 4 | 608 | (E) Given <cwd>/.gitignore exists but mentions neither .s | rewrite | this applies only to a project that keeps Web UI data in its repository; otherwise the suggestion is always false. Evidence: server/src/terminal/image-paste.ts:261-266 |
| 5 | 609 | (E) Given <cwd>/.gitignore exists, when the client POSTs  | rewrite | for a project whose Web UI data is not in the repository the route answers `409 data_not_in_repo`. Evidence: server/src/terminal/routes.ts:411-413 |
| 6 | 610 | (E) Given the embedded-terminal paste listener fires with  | keep |  |
| 7 | 611 | (E) (iterate-2026-05-06 v0.8.2 AC-3) Given the embedded- | rewrite | Ctrl+V and Alt+V are handled by the Command Center and upload a clipboard image too (iterate-2026-10-10-terminal-image-paste-keyboard). Evidence: client/src/components/terminal/terminal-clipboard.ts:18-27 |
| 8 | 612 | (E) (iterate-2026-05-07 v0.8.3 AC-1 — REVERTED in v0.8.5 A | rewrite | given the terminal has focus on an https or localhost page and the browser clipboard holds an image, when the person presses Ctrl+V, Shift+Insert or Alt+V, then the image is uploaded for the task (iterate-2026-10-10-terminal-image-paste-keyboard), so the revert described here no longer stands. Evidence: client/src/components/terminal/terminal-clipboard.ts:18-27 |
| 9 | 613 | (E) (iterate-2026-05-06 v0.8.2 AC-4) Given SHIPWRIGHT_D | keep |  |
| 10 | 614 | (E) (iterate-2026-05-18, terminal-copy-paste AC-8) Given | keep |  |
| 11 | 615 | (T) magic-byte sniff matrix (PNG/JPEG/WEBP/GIF accept; plain | keep |  |
| 12 | 616 | (T) keep-last-N prune + filename-collision-under-same-ms —  | keep |  |
| 13 | 617 | (T) gitignore-suggestion matrix (file missing / line missing | keep |  |
| 14 | 618 | (T) idempotent appendGitignoreLine — server/src/terminal/im | keep |  |
| 15 | 619 | (T) DOM paste handler decision tree (text-only / image-wins  | keep |  |
| 16 | 620 | (T) gitignore-suggestion toast Append → POST /append-gitigno | keep |  |

### FR-01.30

| # | Line | Starts with | Verdict | Change and evidence |
|---|---|---|---|---|
| 1 | 623 | (E) (iterate-2026-05-14, ADR-101) Given a registered pro | rewrite | the default grouping is by project (source is one of the selectable groupings, see the redesign criteria below). Evidence: client/src/lib/triageViewStorage.ts:48; client/src/lib/triageGrouping.ts:13 |
| 2 | 624 | (E) Given the user clicks a triage item card, when the detai | rewrite | the detail dialog's layout and actions are the ones described by the polish and fix-now criteria below (more than three actions; priority, domain and dedup key sit in a collapsed section). Evidence: client/src/components/triage/TriageDetailActions.tsx:57; spec.md FR-01.30 iterate-2026-11-09-triage-polish-r3 |
| 3 | 625 | (E) Given the user clicks Promote, fills priority + domain ( | keep |  |
| 4 | 626 | (E) Given a Promote attempt completed step 6 (ExternalTask c | keep |  |
| 5 | 627 | (E) Given two operators (or two tabs) hit Promote on the sam | unsure | [Q:double-promote] |
| 6 | 628 | (E) Given the user clicks Dismiss with an optional reason, w | rewrite | the event is written by the Shipwright triage tool, which records `by: "cli"`, not `webui`. Evidence: server/src/routes/triage.ts:546-556; shipwright shared/scripts/lib/triage_cli_commands.py (_BY_LABEL = "cli") |
| 7 | 629 | (E) Given the triage tab is active, when 30 s elapse, then t | keep |  |
| 8 | 630 | (E) Given the user navigates away from /triage, when polli | rewrite | there is no `tabActive` flag; leaving the page unmounts the item queries, so only the sidebar count keeps polling. Evidence: client/src/hooks/useTriage.ts:45-80; client/src/layouts/MainLayout.tsx:21 |
| 9 | 631 | (E) Given the project's triage.jsonl is missing or empty (no | keep |  |
| 10 | 632 | (E) Given a Promote body with bad input (missing triageId /  | keep |  |
| 11 | 633 | (E) (iterate-2026-08-13-task-description-length-cap) Giv | keep |  |
| 12 | 634 | (E) Given the projectId in the URL resolves to a synthesized | keep |  |
| 13 | 635 | (E) (iterate-2026-05-15, ADR-102 — triage-card-styling)  | remove | given the Triage page lists items, when it is shown, then each item is one row inside its group rather than a card (iterate-2026-11-12-triage-lanes-rows). Evidence: client/src/components/triage/TriageItemRow.tsx:1-12; client/src/components/triage/TriageDetailModal.tsx:159-161 |
| 14 | 636 | (E) (iterate-2026-05-15-triage-promote-500, ADR-106) Giv | rewrite | since iterate-2026-08-10 (#357) every triage write is executed by the Shipwright triage tool under its own lock; the Command Center takes no `.weblock` for triage. Evidence: server/src/core/triage-cli-runner.ts:1-20 (commit 03e4d5d72) |
| 15 | 637 | (E) (iterate-2026-05-15-triage-promote-500, ADR-106) Giv | rewrite | a busy lock is the tool's lock timeout (or a locked `sdk-sessions.json`) and still answers 503 `lock_unavailable`; an item or triage store the tool cannot find still answers 404 `triage_item_not_found`, an item no longer in triage answers 409 `triage_item_not_in_triage_state`, any other tool failure answers 502 `triage_write_failed` (not 500), and a missing tool answers 503 `engine_unavailable`. Evidence: server/src/routes/triage.ts:596-627 |
| 16 | 638 | (E) Given a triage item whose append event carries a non | keep |  |
| 17 | 639 | (E) Given a triage item with source === "github" whose  | keep |  |
| 18 | 640 | (E) (iterate-2026-05-21-triage-fix-now-and-phase-slash)  | keep |  |
| 19 | 641 | (E) (iterate-2026-05-21-triage-fix-now-and-phase-slash)  | keep |  |
| 20 | 642 | (E) (iterate-2026-05-22-triage-fix-now-project-preselect) | keep |  |
| 21 | 643 | (E) (iterate-2026-06-08-triage-outbox-union-reader, MODIFY | keep |  |
| 22 | 644 | (E) (iterate-2026-06-08-triage-outbox-union-reader, MODIFY | rewrite | the Shipwright triage tool chooses the file now; `core/triage-write.ts` was removed (#357). Evidence: server/src/core/triage-cli-runner.ts:4-8 (commit 03e4d5d72) |
| 23 | 645 | (E) (iterate-2026-06-10-triage-pending-delivery-badge, MOD | keep |  |
| 24 | 646 | (E) (iterate-2026-07-18-triage-jsonl-record-boundary, MODI | keep |  |
| 25 | 647 | (E) (iterate-2026-07-18-triage-jsonl-record-boundary, MODI | rewrite | the newline guard moved with the writer into the Shipwright triage tool; the Command Center no longer appends to triage files. Evidence: server/src/core/triage-cli-runner.ts:4-8 (commit 03e4d5d72) |
| 26 | 648 | (E) (iterate-2026-07-18-triage-jsonl-record-boundary, MODI | keep |  |
| 27 | 649 | (E) (iterate-2026-08-05-triage-deferred-envelope, MODIFY) | keep |  |
| 28 | 650 | (E) (iterate-2026-08-05-triage-deferred-envelope, MODIFY) | keep |  |
| 29 | 651 | (E) (iterate-2026-08-05-triage-deferred-envelope, MODIFY) | keep |  |
| 30 | 652 | (E) (iterate-2026-11-08-triage-page-redesign, MODIFY) Gi | keep |  |
| 31 | 653 | (E) (iterate-2026-11-08-triage-page-redesign, MODIFY) Gi | keep |  |
| 32 | 654 | (E) (iterate-2026-11-08-triage-page-redesign, MODIFY) Gi | keep |  |
| 33 | 655 | (E) (iterate-2026-11-08-triage-page-redesign, MODIFY) Gi | rewrite | the summary row is the compact pill row of iterate-2026-11-13, and the header search is offered at any list size. Evidence: client/src/pages/TriagePage.test.tsx ("the header search is offered at any list size"); client/src/components/triage/TriageHeaderTools.tsx:12-23 |
| 34 | 656 | (E) (iterate-2026-11-08-triage-page-redesign, MODIFY) Gi | keep |  |
| 35 | 657 | (E) (iterate-2026-11-08-triage-page-redesign, MODIFY) Gi | keep |  |
| 36 | 658 | (E) (iterate-2026-11-08-triage-page-redesign, MODIFY) Gi | keep |  |
| 37 | 659 | (E) (iterate-2026-11-09-triage-fixnow-task, MODIFY) Give | keep |  |
| 38 | 660 | (E) (iterate-2026-11-09-triage-fixnow-task, MODIFY) Give | keep |  |
| 39 | 661 | (E) (iterate-2026-11-09-triage-fixnow-task, MODIFY) Give | keep |  |
| 40 | 662 | (E) (iterate-2026-11-09-triage-fixnow-task, MODIFY) Give | keep |  |
| 41 | 663 | (E) (iterate-2026-11-09-triage-polish-r3, MODIFY) Given  | rewrite | cards in two or three columns were replaced by one row per item (iterate-2026-11-12-triage-lanes-rows); the project dropdown still shows names without counts. Evidence: client/src/components/triage/TriageGroupList.tsx:2-4; client/src/components/triage/TriageHeaderTools.tsx:33 |
| 42 | 664 | (E) (iterate-2026-11-18-triage-project-filter-independent, | keep |  |
| 43 | 665 | (E) (iterate-2026-11-09-triage-polish-r3, MODIFY) Given  | keep |  |
| 44 | 666 | (E) (iterate-2026-11-09-triage-polish-r3, MODIFY) Given  | rewrite | a list row no longer carries the pill row (iterate-2026-11-12): it shows the returned flag, the project name where needed and a severity number; the pills are in the detail dialog. Evidence: client/src/components/triage/TriageItemRow.tsx:95-150 |
| 45 | 667 | (E) (iterate-2026-11-09-triage-polish-r3, MODIFY) Given  | keep |  |
| 46 | 668 | (E) (iterate-2026-11-11-triage-card-dialog-polish, MODIFY) | skipped (open PR) |  |
| 47 | 669 | (E) (iterate-2026-11-09-triage-polish-r3, MODIFY) Given  | keep |  |
| 48 | 670 | (E) (iterate-2026-11-09-triage-polish-r3, MODIFY) Given  | keep |  |
| 49 | 671 | (E) (iterate-2026-08-08-triage-filters-sort-parked, MODIFY | keep |  |
| 50 | 672 | (E) (iterate-2026-08-08-triage-amend-reader, MODIFY) Giv | keep |  |
| 51 | 673 | (E) (iterate-2026-08-08-triage-amend-reader) Given an op | rewrite | Edit is a button in the action row at the bottom, not a pencil in the header (iterate-2026-11-09-triage-polish-r3). Evidence: client/src/components/triage/TriageDetailActions.tsx:57-63 |
| 52 | 674 | (E) (iterate-2026-08-08-triage-amend-reader, AC9) Given  | rewrite | `core/triage-write.ts` no longer exists; the signal is computed by `core/triage-board-read.ts`. Evidence: server/src/core/triage-board-read.ts:32,68 |
| 53 | 675 | (T) TS readAllItems parity with Python read_all_items ov | keep |  |
| 54 | 676 | (T) Record-boundary recovery unit contract — 27 cases over  | keep |  |
| 55 | 677 | (T) Writer newline guard + the two halves composing on a los | unsure | [Q:test-pointers] Spec line left unchanged (format gate). Intended remove: the writer and this test file were removed when writes moved to the Shipwright triage tool (#357). Evidence: commit 03e4d5d72 |
| 56 | 678 | (T) Store-level recovery (union, status-overlay composition, | keep |  |
| 57 | 679 | (T) F0.5 surface=api — recovery through the real Hono route: | keep |  |
| 58 | 680 | (T) TS union readAllItems parity with Python over a tracke | unsure | [Q:test-pointers] Spec line left unchanged (format gate). Intended rewrite: `triage-write.test.ts` was removed with the writer; the tracked-plus-outbox parity check is in `server/src/core/triage-store.union.test.ts`. Evidence: server/src/core/triage-store.union.test.ts:215; commit 03e4d5d72 |
| 59 | 681 | (T) pendingDelivery CLI-parity gate: TS open-items project | keep |  |
| 60 | 682 | (T) Cross-store atomicity: mock appendFileSync throw → 207 | unsure | [Q:test-pointers] Spec line left unchanged (format gate). Intended rewrite: `server/src/routes/triage.test.ts` was removed (#357); the ambiguous-result case is in `server/src/routes/triage-cli-routes.test.ts`. Evidence: server/src/routes/triage-cli-routes.test.ts:211 |
| 61 | 683 | (T) Promote happy / 409 / 404 / 400 matrix — server/src/rou | unsure | [Q:test-pointers] Spec line left unchanged (format gate). Intended rewrite: covered now by `server/src/routes/triage-cli-routes.test.ts` (failure categories and recovered promote). Evidence: server/src/routes/triage-cli-routes.test.ts:136 |
| 62 | 684 | (T) Dismiss + Snooze single-file write + status round-trip — | unsure | [Q:test-pointers] Spec line left unchanged (format gate). Intended rewrite: covered now by `server/src/routes/triage-cli-routes.test.ts`. Evidence: server/src/routes/triage-cli-routes.test.ts:30,49 |
| 63 | 685 | (T) Counts aggregation across projects — server/src/routes/ | unsure | [Q:test-pointers] Spec line left unchanged (format gate). Intended rewrite: `server/src/routes/triage.test.ts` was removed; counts are exercised in `server/src/routes/triage.revisit.test.ts` and `server/src/routes/triage.outbox-union.test.ts`. Evidence: server/src/routes/triage.outbox-union.test.ts:66; server/src/routes/triage.revisit.test.ts:127; commit 03e4d5d72 |
| 64 | 686 | (T) findByPromotedFromTriageId finder + idempotency on ret | unsure | [Q:test-pointers] Spec line left unchanged (format gate). Intended rewrite: the test is in `server/src/core/sdk-sessions-store.findByPromoted.test.ts`. Evidence: server/src/core/sdk-sessions-store.findByPromoted.test.ts:1 |
| 65 | 687 | (T) TriagePage empty-state / loaded-state / item-card render | keep |  |
| 66 | 688 | (T) PromoteModal form validation + comma-split tags + submit | keep |  |
| 67 | 689 | (T) TriageBadge orange + 99+ + null-when-zero — client/src/ | unsure | [Q:test-pointers] Spec line left unchanged (format gate). Intended rewrite: the file is `client/src/components/sidebar/TriageBadge.test.tsx`. Evidence: client/src/components/sidebar/TriageBadge.test.tsx:16 |
| 68 | 690 | (T) Card white-surface + shadow class guards — client/src/c | unsure | [Q:test-pointers] Spec line left unchanged (format gate). Intended remove: the card component and its test were removed (#586). Evidence: commit d1aa5209c |
| 69 | 691 | (T) Detail / Promote dialog wizard-token guards — client/sr | keep |  |
| 70 | 692 | (T) Real-browser visual regression — card white-surface + sh | unsure | [Q:stale-e2e] |
| 71 | 693 | (T) readAllItems/composer revisit-expiry overlay parity, e | keep |  |
| 72 | 694 | (T) CLI-parity envelope ({contractVersion, open, deferred} | keep |  |
| 73 | 695 | (T) Snooze/Dismiss revisitAt validation matrix + counts d | keep |  |
| 74 | 696 | (T) Deferred section render + Snooze revisit-date field + em | unsure | [Q:test-pointers] Spec line left unchanged (format gate). Intended rewrite: both files were removed by the page redesign (#586); covered now by `client/src/lib/triageSnooze.test.ts` and `client/src/pages/TriagePage.test.tsx`. Evidence: client/src/lib/triageSnooze.test.ts; client/src/pages/TriagePage.test.tsx:143; commit d1aa5209c |
| 75 | 697 | (T) End-to-end against a real built stack: expired park auto | keep |  |
| 76 | 698 | (T) Exclude-set filter semantics, two-level sort (incl. seco | keep |  |
| 77 | 699 | (T) Filter/sort bar composition (WCAG 2.5.3 accessible-name  | unsure | [Q:test-pointers] Spec line left unchanged (format gate). Intended rewrite: these three files were removed by the page redesign (#586); the filter behaviour is tested in `client/src/pages/TriagePage.test.tsx`. Evidence: client/src/pages/TriagePage.test.tsx:143; commit d1aa5209c |
| 78 | 700 | (T) Hidden-count indicators, all-filtered-out vs. genuine-em | unsure | [Q:test-pointers] Spec line left unchanged (format gate). Intended rewrite: `PerProjectTriageSection` was removed (#586/#598); covered by `client/src/pages/TriagePage.test.tsx`. Evidence: client/src/pages/TriagePage.test.tsx:143; commits d1aa5209c, 509ee4097 |
| 79 | 701 | (T) Parked filter default-hidden + due-park bypass (AC8) + d | unsure | [Q:test-pointers] Spec line left unchanged (format gate). Intended rewrite: `PerProjectTriageSection` was removed (#586/#598); covered by `client/src/hooks/useTriageViewState.test.ts` and `client/src/pages/TriagePage.test.tsx`. Evidence: client/src/hooks/useTriageViewState.test.ts; commits d1aa5209c, 509ee4097 |
| 80 | 702 | (T) End-to-end against a real built stack: Priority-exclude  | unsure | [Q:test-pointers] Spec line left unchanged (format gate). Intended rewrite: the file was replaced; see `client/e2e/flows/triage-redesign.spec.ts`. Evidence: client/e2e/flows/triage-redesign.spec.ts:89 |
| 81 | 703 | (T) readAllItems amend-overlay parity with Python read_al | keep |  |
| 82 | 704 | (T) appendAmendEvent write path — delta-only line shape, J | unsure | [Q:test-pointers] Spec line left unchanged (format gate). Intended remove: `appendAmendEvent` and its test were removed when writes moved to the Shipwright triage tool (#357). Evidence: commit 03e4d5d72 |
| 83 | 705 | (T) parseAmendBody validation matrix (contentless / invali | keep |  |
| 84 | 706 | (T) POST /api/triage/:projectId/amend route: happy path (s | unsure | [Q:test-pointers] Spec line left unchanged (format gate). Intended rewrite: the file was removed (#357); the amend route is covered by `server/src/routes/triage-cli-routes.test.ts`. Evidence: server/src/routes/triage-cli-routes.test.ts:49 |
| 85 | 707 | (T) writesRouteToOutbox origin signal (AC9) — true on idle | keep |  |
| 86 | 708 | (T) Edit-toggle visibility (triage-status-only), Detail-vs-f | keep |  |
| 87 | 709 | (T) End-to-end against a real built stack: open Edit, change | keep |  |
| 88 | 710 | (E) (iterate-2026-08-29-compliance-file-viewer) Given an | keep |  |
| 89 | 711 | (T) File-mention detection (bounded regex, extension/SmartVi | keep |  |
| 90 | 712 | (E) (iterate-2026-11-12-triage-lanes-rows, MODIFY) Given | skipped (open PR) |  |
| 91 | 713 | (E) (iterate-2026-11-12-triage-lanes-rows, MODIFY) Given | keep |  |
| 92 | 714 | (E) (iterate-2026-11-12-triage-lanes-rows, MODIFY) Given | skipped (open PR) |  |
| 93 | 715 | (E) (iterate-2026-11-12-triage-lanes-rows, MODIFY) Given | keep |  |
| 94 | 716 | (E) (iterate-2026-11-13-triage-rows-round3, MODIFY) Give | keep |  |
| 95 | 717 | (E) (iterate-2026-11-13-triage-rows-round3, MODIFY) Give | keep |  |
| 96 | 718 | (E) (iterate-2026-11-13-triage-rows-round3, MODIFY) Give | keep |  |
| 97 | 719 | (E) (iterate-2026-11-13-triage-rows-round3, MODIFY) Give | skipped (open PR) |  |
| 98 | 720 | (E) (iterate-2026-12-08-triage-fixref, MODIFY) Given a t | keep |  |

### FR-01.31

| # | Line | Starts with | Verdict | Change and evidence |
|---|---|---|---|---|
| 1 | 724 | (E) Given no network override, when the Hono backend and the | keep |  |
| 2 | 727 | (E) Given HONO_HOST / VITE_HOST is set, when the respect | keep |  |
| 3 | 729 | (E) Given SHIPWRIGHT_NETWORK_PROFILE is set (local \| ta | keep |  |
| 4 | 732 | (F) (iterate-2026-11-28-hono-cve-bump) Given the WebUI b | keep |  |

### FR-01.33

| # | Line | Starts with | Verdict | Change and evidence |
|---|---|---|---|---|
| 1 | 744 | (E) Given a registered project with a campaigns dir, when G | keep |  |
| 2 | 750 | (E) Given a campaign whose campaign.md table says Status= | keep |  |
| 3 | 754 | (E) (iterate-2026-06-11-campaign-events-projection, MODIFY | keep |  |
| 4 | 768 | (E) Given ≥1 campaign with done < total, when TaskBoardPa | unsure | [Q:lane-visibility] |
| 5 | 772 | (E) Given a card's nextPending step, when the user clicks  | rewrite | the Copy launch button was replaced by Launch (step id): after a confirmation the Command Center creates and launches a task with `/shipwright-iterate "<specPath>"` built by the server; it is disabled when there is no launchable step or a run is attached. Evidence: client/src/components/external/CampaignStepLaunchButton.tsx:1-16; server/src/external/launch/campaign-step-branch.ts:188 |
| 6 | 776 | (E) Given the lane is mounted, when a campaign's status.jso | keep |  |
| 7 | 778 | (E) Given a malformed / half-written campaign dir, when the  | keep |  |
| 8 | 781 | (E) (iterate-2026-12-08-2-board-desk, MODIFY, confirmed by | keep |  |
| 9 | 787 | (E) Given an expanded card, the campaign Description (inte | keep |  |
| 10 | 791 | (E) (iterate-2026-12-08-2-board-desk, MODIFY, confirmed by | keep |  |
| 11 | 796 | (E) (iterate-2026-06-03-campaign-status-filter) The endp | rewrite | given a draft campaign that was not dismissed, when the board is shown, then it appears with a Start campaign button (FR-01.61); given every step of a campaign is done, when it is still marked active, then it is not shown. Evidence: client/src/lib/campaignSelectors.ts:14-16,36-44,69-75 |
| 12 | 805 | (T) (iterate-2026-06-03-start-campaign-action, ADR-148)  | keep |  |
| 13 | 817 | (T) Given GET /api/triage/:projectId, when a campaign in t | keep |  |
| 14 | 823 | (T) Given a campaign-umbrella triage item in the Triage deta | keep |  |
| 15 | 830 | (G) (iterate-2026-06-08-campaign-attached-run-guard, MODIF | keep |  |
| 16 | 846 | (E) (iterate-2026-06-09-campaign-board-live-progress, MODI | keep |  |
| 17 | 866 | (E) (iterate-2026-06-12-campaign-dismiss, MODIFY of FR-01. | rewrite | a campaign known only from the completion history now also leaves by itself after three quiet days (iterate-2026-12-08-campaign-board-state). Evidence: client/src/lib/campaignSelectors.ts:36-40 |
| 18 | 887 | (E) (iterate-2026-09-29-campaign-dag-view) Given an expa | keep |  |
| 19 | 888 | (E) Given the scheduler cannot be reached, or it reports tha | keep |  |
| 20 | 889 | (E) Given a step the scheduler reports as waiting on another | keep |  |
| 21 | 890 | (E) Given a campaign runs in its own working copy (.worktre | keep |  |
| 22 | 891 | (E) Given a running campaign with a campaign worktree, when  | keep |  |
| 23 | 896 | (E) Given a unit of a campaign, when its pull request is mer | keep |  |
| 24 | 901 | (E) Given a finished campaign, when the board renders, then  | keep |  |
| 25 | 912 | (E) (iterate-2026-12-08-2-board-desk) Given a campaign s | keep |  |

### FR-01.35

| # | Line | Starts with | Verdict | Change and evidence |
|---|---|---|---|---|
| 1 | 916 | (E) Given a .md/.markdown file selected in the SmartView | keep |  |
| 2 | 919 | (E) Given Edit is clicked, when the modal opens, then a TipT | rewrite | the round trip is `buildEditorExtensions` plus `serializeEditorMarkdown` (there are no `markdownToEditor` / `editorToMarkdown` functions). Evidence: client/src/lib/markdownTiptap.ts:54,90 |
| 3 | 923 | (E) Given the source has YAML frontmatter / inline raw HTML  | rewrite | the warning is now raised for HTML comments, raw HTML it cannot keep, footnotes, code-fence attributes and reference-style links; frontmatter, tables and task lists no longer raise it because they are preserved. Evidence: client/src/lib/markdownTiptap.ts:135-152,231-240; client/src/lib/markdownSaveText.ts |
| 4 | 927 | (E) (iterate-2026-08-31-markdown-raw-html-passthrough) G | keep |  |
| 5 | 937 | (E) Given edits, when the user clicks Review changes, th | keep |  |
| 6 | 941 | (E) Given a confirmed save with a fresh fingerprint, when P | keep |  |
| 7 | 946 | (E) Given the on-disk content hash changed since the editor  | keep |  |
| 8 | 951 | (E) Given the PUT endpoint, when the path is non-.md/.mar | keep |  |
| 9 | 956 | GET /file emits a strong ETag:"sha256:<hex>" content has | keep |  |
| 10 | 958 | Authz inherits the app's loopback + project-scope (getProje | keep |  |
| 11 | 960 | (E) Given the modal is in an editor-visible phase, when it r | rewrite | the toolbar has since gained table and image insertion, so it can add new constructs. Evidence: client/src/components/external/SmartViewer/MarkdownEditorToolbar.tsx:103-104 |
| 12 | 969 | (E) (iterate-2026-11-17-md-editor-table-editing) Given a | keep |  |
| 13 | 970 | (E) (iterate-2026-11-17-md-editor-table-editing) Given a | keep |  |
| 14 | 971 | (E) Given a markdown file is open in the rich-text editor, w | keep |  |

### FR-01.38

| # | Line | Starts with | Verdict | Change and evidence |
|---|---|---|---|---|
| 1 | 977 | (E) (iterate-2026-12-08-3-task-detail, MODIFY) Given Tas | keep |  |
| 2 | 978 | (F) (iterate-2026-09-05-nav-collapse-and-version-badges) | keep |  |
| 3 | 979 | (G) (iterate-2026-12-08-2-board-desk, MODIFY; was iterate- | keep |  |
| 4 | 980 | (H) (iterate-2026-12-08-3-task-detail, MODIFY) Given a t | keep |  |
| 5 | 981 | (I) (iterate-2026-10-08-tablet-mobile-layout-polish) Giv | rewrite | on a phone an Expand button now sits at the end of the task tab bar (point 1), and the description is in the Info view (point 2, see (AN)). Evidence: client/src/components/external/PhoneTaskTabs.tsx:45; spec.md FR-01.38 (AN) |
| 6 | 982 | (J) (iterate-2026-10-08-tablet-mobile-layout-polish) Giv | remove | triage items are rows now, not cards (iterate-2026-11-12-triage-lanes-rows). Evidence: client/src/components/triage/TriageItemRow.tsx:1-12 |
| 7 | 983 | (E) (iterate-2026-12-07-frontend-delivery-performance, MOD | keep |  |
| 8 | 984 | (E) (iterate-2026-12-07-frontend-delivery-performance, MOD | keep |  |
| 9 | 985 | (E) (iterate-2026-12-07-frontend-delivery-performance, MOD | keep |  |
| 10 | 986 | (E) (iterate-2026-12-07-frontend-delivery-performance, MOD | keep |  |
| 11 | 987 | (E) (iterate-2026-12-07-frontend-delivery-performance, MOD | keep |  |
| 12 | 988 | (E) (iterate-2026-12-07-frontend-delivery-performance, MOD | keep |  |
| 13 | 989 | (K) Given a touch device, when a person focuses any field of | keep |  |
| 14 | 990 | (L) Given any screen of the Command Center at any width, whe | keep |  |
| 15 | 991 | (M) Given a touch device, when a person taps a button, tab,  | keep |  |
| 16 | 992 | (N) Given a phone held sideways, when a screen of the Comman | keep |  |
| 17 | 993 | (O) Given a board column, the Inbox list or the Triage list, | keep |  |
| 18 | 994 | (P) Given a phone, when the Command Center shows the Task Bo | keep |  |
| 19 | 995 | (Q) Given a phone, when the person opens the More page, then | keep |  |
| 20 | 996 | (R) Given a tablet or any touch device, when the Command Cen | keep |  |
| 21 | 997 | (S) Given the Task Board or Triage at any width, when the pe | keep |  |
| 22 | 998 | (T) Given a window between 600 and 1440 pixels wide with one | keep |  |
| 23 | 999 | (U) Given a phone, when the person opens the command search  | keep |  |
| 24 | 1000 | (V) Given a touch device, when the terminal is open, then th | keep |  |
| 25 | 1001 | (W) Given a phone or tablet that keeps room at the top of th | keep |  |
| 26 | 1002 | (X) Given the Command Center added again to the home screen  | keep |  |
| 27 | 1003 | (Y) Given a phone, when the person opens Settings, then it s | keep |  |
| 28 | 1004 | (Z) Given a phone, when a settings group is shown, then ever | keep |  |
| 29 | 1005 | (AA) Given the Task states group in Settings, when it is sho | keep |  |
| 30 | 1006 | (AB) Given a phone, when the person opens Diagnostics or the | keep |  |
| 31 | 1007 | (AC) Given the Command Center as a whole fails to draw, not  | keep |  |
| 32 | 1008 | (AD) Given a phone, when the Task Board is shown, then one c | keep |  |
| 33 | 1009 | (AE) Given a phone or tablet, when a person moves a card to  | keep |  |
| 34 | 1010 | (AF) Given a phone, when the person presses the filter butto | keep |  |
| 35 | 1011 | (AG) Given a phone or tablet, when the person collapses the  | keep |  |
| 36 | 1012 | (AH) Given a phone or tablet, when the person hides the Camp | keep |  |
| 37 | 1013 | (AI) Given a phone or tablet, when the Task Board is shown,  | keep |  |
| 38 | 1014 | (AJ) Given a phone, when the person starts a new task, edits | keep |  |
| 39 | 1015 | (AK) Given a phone, when a task card is shown, then its tags | keep |  |
| 40 | 1016 | (AL) Given a phone, when the person opens the menu of a task | keep |  |
| 41 | 1017 | (AM) Given a logbook entry on a project's Ship's Log page, w | keep |  |
| 42 | 1018 | (AN) Given a phone or tablet, when Task Detail is shown, the | keep |  |
| 43 | 1019 | (AO) Given an update of the Command Center whose new web app | keep |  |
| 44 | 1020 | (AP) Given a running Command Center, also on Windows, when a | keep |  |
| 45 | 1021 | (E) (iterate-2026-12-08-5-inbox) Given a mouse, when the | keep |  |
| 46 | 1022 | (E) (iterate-2026-12-08-5-inbox) Given a phone or tablet | keep |  |
| 47 | 1023 | (E) (iterate-2026-12-08-5-inbox) Given a desktop or a ta | keep |  |
| 48 | 1024 | (E) (iterate-2026-12-08-5-inbox) Given a phone or a tabl | keep |  |
| 49 | 1025 | (E) (iterate-2026-12-08-5-inbox) Given a phone, when a p | keep |  |
| 50 | 1026 | (E) (iterate-2026-12-08-5-inbox) Given a phone or tablet | keep |  |
| 51 | 1027 | (AQ) Given a phone, when the person edits a Markdown file or | keep |  |
| 52 | 1028 | (AR) Given a phone or tablet with the on-screen keyboard ope | keep |  |
| 53 | 1029 | (AS) Given a phone or tablet and changed text in the Markdow | keep |  |
| 54 | 1030 | (E) (iterate-2026-12-08-2-board-desk) Given a wide scree | keep |  |
| 55 | 1031 | (E) (iterate-2026-12-08-2-board-desk) Given a wide scree | keep |  |
| 56 | 1032 | (E) (iterate-2026-12-08-2-board-desk) Given the list vie | keep |  |
| 57 | 1033 | (E) (iterate-2026-12-08-2-board-desk) Given a person sta | keep |  |

### FR-01.43

| # | Line | Starts with | Verdict | Change and evidence |
|---|---|---|---|---|
| 1 | 1037 | (A) Given a project whose <path>/.shipwright/compliance/das | keep |  |
| 2 | 1042 | (B) Given a project with no dashboard.md, then the endpoint  | keep |  |
| 3 | 1044 | (C) Given a dashboard whose grade line is unparseable, then  | keep |  |
| 4 | 1046 | (D) Given an unknown OR synthesized projectId → 404 project | keep |  |
| 5 | 1049 | (E) controlVerdictMarkdown spans the ## … Control Verdict | keep |  |
| 6 | 1052 | (F) The badge is a colored pill (A→emerald / B→amber / ≤C→re | rewrite | given a project with a compliance grade, when the Projects page is shown, then the badge sits on that project's card, not in a table column. Evidence: client/src/components/external/ProjectLogCard.tsx:114; client/src/pages/TaskBoardPage.tsx:328 |
| 7 | 1056 | (G) Clicking the badge opens ComplianceDetailModal (Radix  | keep |  |
| 8 | 1060 | Read-only: this iterate adds NO write surface under .shipwr | keep |  |

### FR-01.59

| # | Line | Starts with | Verdict | Change and evidence |
|---|---|---|---|---|
| 1 | 1065 | (E) (iterate-2026-12-06-intent-pyramid-webui-u9a, recorded | keep |  |
| 2 | 1066 | (E) (iterate-2026-12-06-intent-pyramid-webui-u9a, recorded | keep |  |
| 3 | 1067 | (E) (iterate-2026-12-06-intent-pyramid-webui-u9a, recorded | keep |  |

### FR-01.66

| # | Line | Starts with | Verdict | Change and evidence |
|---|---|---|---|---|
| 1 | 1071 | (E) (iterate-2026-08-02-mobile-work-mode) Given Mission  | remove | narrow Mission has the tabs Overview, Activity and Info (no Detail tab), and on a phone these are the task's Mission and Info tabs (iterate-2026-11-02-mission-links-viewer-probe). Evidence: client/src/components/external/mission/MissionCompactTabs.tsx:14-18; client/src/components/external/mission/MissionBody.tsx:10-18 |
| 2 | 1072 | (E) (iterate-2026-08-02-mobile-work-mode) Given an avail | remove | there is no Detail tab; a document link opens as a Viewer tab under Info (iterate-2026-11-02-mission-links-viewer-probe). Evidence: client/src/components/external/mission/MissionBody.tsx:141-149 |
| 3 | 1075 | (A) (iterate-2026-07-18-mission-s1-resolver-core-artifacts | keep |  |
| 4 | 1084 | (B) Scenario detection is server-side and ordered, first-m | keep |  |
| 5 | 1091 | (C) Each artifact carries one of five states — available ·  | keep |  |
| 6 | 1095 | (D) Requirement is fold-resolved through spec.md + ## | keep |  |
| 7 | 1099 | (E) Commit reports a real merge state: the PR number is  | keep |  |
| 8 | 1105 | (F) Durable association: on the FIRST valid resolve of a | keep |  |
| 9 | 1111 | (G) Read-roots are the configured project root ∪ the worktre | keep |  |
| 10 | 1118 | (H) The top-right Tests and Serves chips read the re | keep |  |
| 11 | 1122 | (P) (iterate-2026-08-08-tests-total-skip-contract) A rec | keep |  |
| 12 | 1133 | (Q) (iterate-2026-08-11-mis-1-mission-artifacts) An iter | keep |  |
| 13 | 1146 | Scenarios 1/3/4/5 keep today's behaviour verbatim (this is a | keep |  |
| 14 | 1149 | (I) (iterate-2026-07-19-mission-s2-tests-review-decisions) | keep |  |
| 15 | 1171 | (J) (iterate-2026-07-19-mission-s3-pipeline-campaign-polis | keep |  |
| 16 | 1198 | (K) (iterate-2026-07-19-mission-decisions-drops-store-hone | keep |  |
| 17 | 1222 | (K) (iterate-2026-07-19-mission-s4-honest-lifecycle-stage) | keep |  |
| 18 | 1245 | (L) (iterate-2026-07-21-mission-run-identity-recovery) T | keep |  |
| 19 | 1272 | (M) (iterate-2026-07-22-mission-review-record) The Revie | keep |  |
| 20 | 1287 | (N) (iterate-2026-07-23-mission-viewer-scroll-popout) Th | keep |  |
| 21 | 1302 | (O) (iterate-2026-07-31-review-record-tolerant-reader) A | keep |  |
| 22 | 1330 | (R) (iterate-2026-08-20-mission-feed-content) The Activi | rewrite | given a command that is not a test run fails, when the Activity feed is built, then no blocker or error card is added for it (iterate-2026-10-30-m1-quick-wins). Evidence: client/src/lib/missionActivityFeedTypes.ts:5 (commit 59d90904d) |
| 23 | 1356 | (R) (iterate-2026-08-22-mission-feed-fixes) The prior it | keep |  |
| 24 | 1379 | (E) (iterate-2026-07-23-intent-launcher-front-door) Give | keep |  |
| 25 | 1386 | (E) (iterate-2026-07-23-intent-launcher-front-door) Give | keep |  |
| 26 | 1391 | (E) (iterate-2026-07-23-intent-launcher-front-door) Give | keep |  |
| 27 | 1396 | (E) (iterate-2026-07-23-intent-launcher-front-door) Give | keep |  |
| 28 | 1400 | (E) (iterate-2026-07-23-intent-launcher-front-door) Give | keep |  |
| 29 | 1405 | (S) (iterate-2026-08-25-mission-feed-progress-narration, a | rewrite | given a command that is not a test run fails, when the Activity feed is built, then there is no `blocker` card for it to carry narration (iterate-2026-10-30-m1-quick-wins). Evidence: client/src/lib/missionActivityFeedTypes.ts:5 (commit 59d90904d) |
| 30 | 1433 | (T) (iterate-2026-09-09-mission-ac-coverage-view) Given  | keep |  |

### FR-01.70

| # | Line | Starts with | Verdict | Change and evidence |
|---|---|---|---|---|
| 1 | 1444 | (A) (iterate-2026-08-17-org-route-leads) Five host+secre | rewrite | given the Leadwright tool saves a file with the shared secret, when the target is a lead's charter, then the route answers 409 and writes nothing (see (E)); the five shared organization documents are still saved. Evidence: server/src/external/org/file-write.ts:36-40,123 |
| 2 | 1457 | (B) (iterate-2026-08-18-org-route-beat-register) A relea | keep |  |
| 3 | 1472 | (C) (iterate-2026-08-18-org-route-beat-register) GET /a | keep |  |
| 4 | 1483 | (D) (iterate-2026-08-18-org-route-beat-register) GET /a | keep |  |
| 5 | 1490 | (E) (iterate-2026-11-30-b2-bridge-write) Given the Leadw | keep |  |

### FR-01.71

| # | Line | Starts with | Verdict | Change and evidence |
|---|---|---|---|---|
| 1 | 1500 | (A) (iterate-2026-08-26-org-page) The Org page renders,  | rewrite | given Leadwright's state file lists assistants, when the Org page is shown, then they come from that file rather than `org-chart.json`, a New assistant link stands in place of the add-lead ghost card, the first shared document is `leadwright.json`, and no card offers to edit a charter (see (C)). Evidence: client/src/components/org/OrgSharedDocs.tsx:31-36; client/src/pages/OrgPage.tsx:2-20 |
| 2 | 1513 | (B) (iterate-2026-11-30-b1-bridge-read) Given Leadwright | rewrite | one exception: with no state file but a Leadwright command that answers, the not-set-up state offers to create the first assistant (FR-01.73). Evidence: client/src/pages/OrgPage.tsx:12-14 |
| 3 | 1524 | (C) (iterate-2026-08-26-org-page, iterate-2026-11-30-b2-br | unsure | [Q:countersign-gate] |
| 4 | 1532 | (D) (iterate-2026-09-01-org-thread-view, iterate-2026-09-0 | keep |  |
| 5 | 1543 | (E) (iterate-2026-09-06-org-lead-staleness-register, leadw | keep |  |
| 6 | 1560 | (F) (iterate-2026-09-06-decisions-proposed-countersign)  | keep |  |
| 7 | 1581 | (G) (iterate-2026-11-30-b1-bridge-read) Given an assista | keep |  |
| 8 | 1593 | (F) (iterate-2026-11-30-b1-bridge-read, iterate-2026-11-30 | remove | the seven-question lead setup wizard was replaced by the New-assistant wizard (FR-01.73), whose Finish asks Leadwright to create the assistant. Evidence: client/src/router.tsx:71; spec.md FR-01.73 row |
| 9 | 1601 | (E) (iterate-2026-11-23-w3-reject-audit) Given a propose | keep |  |
| 10 | 1602 | (E) (iterate-2026-11-23-w3-reject-audit) Given a key the | keep |  |
| 11 | 1604 | (H) (iterate-2026-11-23-w2-entry-view) Given a proposal  | keep |  |
| 12 | 1614 | (E) (iterate-2026-11-23-w4-edit-before-approve) Given a  | keep |  |
| 13 | 1620 | (E) (iterate-2026-11-23-w4-edit-before-approve) Given a  | keep |  |
| 14 | 1625 | (E) (iterate-2026-11-24-org-proposals-hardening) Given t | keep |  |
| 15 | 1629 | (E) (iterate-2026-11-24-org-proposals-hardening) Given a | keep |  |
| 16 | 1633 | (E) (iterate-2026-11-24-org-proposals-hardening) Given a | keep |  |
| 17 | 1637 | (E) (iterate-2026-11-24-org-proposals-hardening) Given t | keep |  |
| 18 | 1641 | (E) (iterate-2026-11-24-org-proposals-hardening) Given a | keep |  |
| 19 | 1644 | (E) (iterate-2026-11-24-org-proposals-hardening) Given a | keep |  |
| 20 | 1649 | (E) (iterate-2026-11-24-org-proposals-limits-closeout) G | keep |  |
| 21 | 1655 | (E) (iterate-2026-11-24-org-proposals-limits-closeout) G | keep |  |
| 22 | 1662 | (E) (iterate-2026-11-24-org-proposals-limits-closeout) G | keep |  |
| 23 | 1669 | (E) (iterate-2026-11-24-org-proposals-limits-closeout) G | keep |  |
| 24 | 1675 | (E) (iterate-2026-11-24-org-proposals-limits-closeout) G | keep |  |
| 25 | 1681 | (E) (iterate-2026-11-24-evidence-line-quote-grammar) Giv | keep |  |
| 26 | 1688 | (F) (iterate-2026-11-28-evidence-file-event-pointers) Gi | keep |  |
| 27 | 1697 | (F) (iterate-2026-11-28-decision-reject-reason) Given a  | keep |  |
| 28 | 1704 | (F) (iterate-2026-11-28-decision-reject-reason) Given a  | keep |  |
| 29 | 1708 | (F) (iterate-2026-11-28-decision-reject-reason) Given a  | keep |  |
| 30 | 1712 | (F) (iterate-2026-11-28-decision-record-evidence) Given  | keep |  |
| 31 | 1722 | (F) (iterate-2026-11-28-decision-record-evidence) Given  | keep |  |
| 32 | 1730 | (F) (iterate-2026-11-30-b1-bridge-read) Given Leadwright | keep |  |
| 33 | 1734 | (F) (iterate-2026-11-30-b1-bridge-read) Given Leadwright | keep |  |
| 34 | 1738 | (I) (iterate-2026-11-30-b2-bridge-write) Given the Comma | keep |  |
| 35 | 1747 | (J) (iterate-2026-11-30-b2-bridge-write) Given a request | keep |  |
| 36 | 1754 | (K) (iterate-2026-11-30-b2-bridge-write) Given Leadwrigh | keep |  |
| 37 | 1758 | (L) (iterate-2026-11-30-b2-bridge-write) Given Leadwrigh | keep |  |
| 38 | 1762 | (M) (iterate-2026-12-01-14b-assistant-page) Given an ass | keep |  |
| 39 | 1766 | (N) (iterate-2026-12-01-14b-assistant-page) Given the as | keep |  |
| 40 | 1770 | (O) (iterate-2026-12-01-14b-assistant-page) Given an ass | keep |  |
| 41 | 1774 | (E) (iterate-2026-12-01-4a1-start-route) Given Leadwrigh | keep |  |
| 42 | 1779 | (E) (iterate-2026-12-01-4a1-start-route) Given many refu | keep |  |
| 43 | 1782 | (P) (iterate-2026-12-01-14a-org-page) Given an inactive  | keep |  |
| 44 | 1786 | (Q) (iterate-2026-12-01-14a-org-page) Given an archived  | keep |  |
| 45 | 1791 | (R) (iterate-2026-12-01-14a-org-page) Given an archived  | keep |  |
| 46 | 1797 | (S) (iterate-2026-12-01-14a-org-page) Given a request fr | keep |  |
| 47 | 1802 | (T) (iterate-2026-12-01-10-fold-learnings) Given an assi | keep |  |
| 48 | 1806 | (U) (iterate-2026-12-01-10-fold-learnings) Given the ass | keep |  |
| 49 | 1811 | (V) (iterate-2026-12-02-6-approval-route) Given an assis | keep |  |
| 50 | 1815 | (W) (iterate-2026-12-02-6-approval-route) Given an assis | keep |  |
| 51 | 1819 | (X) (iterate-2026-12-02-6-approval-route) Given an assis | keep |  |
| 52 | 1824 | (Y) (iterate-2026-12-02-6-approval-route) Given a reques | keep |  |
| 53 | 1830 | (Y) (iterate-2026-12-02-14d-assistant-item-actions, AS-19, | keep |  |
| 54 | 1831 | (Y) (iterate-2026-12-02-14d-assistant-item-actions, AS-19) | keep |  |
| 55 | 1832 | (Y) (iterate-2026-12-02-14d-assistant-item-actions, AS-19) | keep |  |
| 56 | 1833 | (Z) (iterate-2026-12-02-9b-edit-dialogs) Given the opera | keep |  |
| 57 | 1834 | (Z) (iterate-2026-12-02-9b-edit-dialogs) Given the opera | keep |  |
| 58 | 1835 | (Z) (iterate-2026-12-02-9b-edit-dialogs) Given the assis | keep |  |
| 59 | 1836 | (Z) (iterate-2026-12-02-9b-edit-dialogs) Given the skill | keep |  |
| 60 | 1837 | (Z) (iterate-2026-12-02-9b-edit-dialogs) Given a skill c | keep |  |
| 61 | 1838 | (AA) (iterate-2026-12-02-14c-learning-lines, AS-11) Give | keep |  |
| 62 | 1839 | (AA) (iterate-2026-12-02-14c-learning-lines, AS-11) Give | keep |  |
| 63 | 1840 | (AA) (iterate-2026-12-02-14c-learning-lines, AS-11) Give | keep |  |
| 64 | 1841 | (AA) (iterate-2026-12-02-14c-learning-lines, AS-11) Give | keep |  |
| 65 | 1842 | (AA) (iterate-2026-12-02-14c-learning-lines, AS-11) Give | keep |  |
| 66 | 1843 | (AA) (iterate-2026-12-02-14c-learning-lines, AS-11) Give | keep |  |
| 67 | 1844 | (Y) (iterate-2026-12-02-7-messages-ui, AS-17) Given two  | keep |  |
| 68 | 1845 | (Y) (iterate-2026-12-02-7-messages-ui, AS-19) Given an a | keep |  |
| 69 | 1846 | (Y) (iterate-2026-12-02-7-messages-ui, AS-19) Given a fi | keep |  |
| 70 | 1847 | (Y) (iterate-2026-12-02-7-messages-ui, AS-17, AS-19) Giv | keep |  |
| 71 | 1848 | (Y) (iterate-2026-12-03-12-watcher-items, AS-6, AS-19; cha | keep |  |
| 72 | 1849 | (Y) (iterate-2026-12-03-12-watcher-items, AS-6, AS-19; cha | keep |  |
| 73 | 1850 | (Y) (iterate-2026-12-03-12-watcher-items, AS-6) Given an | keep |  |
| 74 | 1851 | (Y) (iterate-2026-12-03-12-watcher-items, AS-6; changed by | keep |  |
| 75 | 1852 | (Y) (iterate-2026-12-03-12-watcher-items, AS-6) Given an | keep |  |
| 76 | 1853 | (Y) (iterate-2026-12-03-watcher-under-session, AS-6) Giv | keep |  |
| 77 | 1854 | (Y) (iterate-2026-12-07-org-ui-fixes) Given the page of  | keep |  |
| 78 | 1855 | (Y) (iterate-2026-12-07-org-ui-fixes) Given the page of  | keep |  |
| 79 | 1856 | (Y) (iterate-2026-12-07-org-ui-fixes) Given the Org page | keep |  |
| 80 | 1857 | (AB) (iterate-2026-12-08-7-org) Given the Org page, when | keep |  |
| 81 | 1858 | (AB) (iterate-2026-12-08-7-org) Given a wide screen, whe | keep |  |
| 82 | 1859 | (AB) (iterate-2026-12-08-7-org) Given the page of an ass | keep |  |
| 83 | 1860 | (AB) (iterate-2026-12-08-7-org) Given an assistant waits | keep |  |
| 84 | 1861 | (AB) (iterate-2026-12-08-7-org) Given a phone, when the  | keep |  |

### FR-01.74

| # | Line | Starts with | Verdict | Change and evidence |
|---|---|---|---|---|
| 1 | 1865 | (E) (iterate-2026-09-16-codex-light-webui) Given a globa | rewrite | the runtime is fixed from the first launch; before that the Edit dialog can still change it. Evidence: server/src/external/tasks/patch.ts:250-262 |
| 2 | 1875 | (E) (iterate-2026-09-16-codex-light-webui) Given a task' | rewrite | the Codex settings are named `approval_policy` and `approvals.reviewer`. Evidence: server/src/core/launcher-codex.ts:101-134 |
| 3 | 1884 | (E) (iterate-2026-09-16-codex-light-webui) Given the cre | keep |  |
| 4 | 1891 | (E) (iterate-2026-09-16-codex-light-webui) Given a Codex | keep |  |
| 5 | 1900 | (E) (iterate-2026-09-16-codex-light-webui) Given a Codex | keep |  |
| 6 | 1907 | (E) (iterate-2026-09-16-codex-light-webui) Given a task' | keep |  |
| 7 | 1913 | (E) (iterate-2026-09-16-codex-light-webui) Given the rea | keep |  |
| 8 | 1921 | (E) (iterate-2026-09-23-codextender-webui-integration) G | keep |  |

### FR-01.75

| # | Line | Starts with | Verdict | Change and evidence |
|---|---|---|---|---|
| 1 | 1970 | (E) (iterate-2026-10-25-custom-stack-profiles-ui) Given  | keep |  |
| 2 | 1971 | (E) (iterate-2026-10-25-custom-stack-profiles-ui) Given  | keep |  |
| 3 | 1972 | (E) (iterate-2026-10-25-custom-stack-profiles-ui) Given  | keep |  |
| 4 | 1973 | (E) (iterate-2026-10-25-custom-stack-profiles-ui) Given  | keep |  |
| 5 | 1974 | (E) (iterate-2026-10-25-custom-profiles-preview-and-adopt- | keep |  |
| 6 | 1975 | (E) (iterate-2026-10-25-custom-profiles-preview-and-adopt- | keep |  |
| 7 | 1976 | (E) (iterate-2026-10-25-wizard-profile-contract-and-adopt- | keep |  |
| 8 | 1977 | (E) (iterate-2026-10-25-wizard-profile-contract-and-adopt- | keep |  |

### FR-01.76

| # | Line | Starts with | Verdict | Change and evidence |
|---|---|---|---|---|
| 1 | 1981 | (E) (iterate-2026-11-22-w3-reminders-in-inbox, changed by  | keep |  |
| 2 | 1982 | (E) (iterate-2026-11-22-w3-reminders-in-inbox, changed by  | keep |  |
| 3 | 1983 | (E) (iterate-2026-11-22-w3-reminders-in-inbox) Given any | keep |  |
| 4 | 1984 | (E) (iterate-2026-11-22-w3-reminders-in-inbox, amended ite | keep |  |
| 5 | 1985 | (E) (iterate-2026-11-22-w3-reminders-in-inbox) Given "+  | keep |  |
| 6 | 1986 | (E) (iterate-2026-11-23-reminders-followups) Given some  | keep |  |
| 7 | 1987 | (E) (iterate-2026-11-23-reminders-followups) Given a par | keep |  |
| 8 | 1988 | (E) (iterate-2026-11-23-reminders-followups) Given a reg | keep |  |

### FR-01.77

| # | Line | Starts with | Verdict | Change and evidence |
|---|---|---|---|---|
| 1 | 1992 | (E) (iterate-2026-11-22-w4-mail-timer) Given mail has ne | keep |  |
| 2 | 1993 | (E) (iterate-2026-11-22-w4-mail-timer) Given mail is on, | keep |  |
| 3 | 1994 | (E) (iterate-2026-11-22-w4-mail-timer) Given a reminder  | keep |  |
| 4 | 1995 | (E) (iterate-2026-11-22-w4-mail-timer) Given an SMTP pas | keep |  |
| 5 | 1996 | (E) (iterate-2026-11-22-w4-mail-timer) Given the mail se | unsure | [Q:mail-retry] |

### FR-01.78

| # | Line | Starts with | Verdict | Change and evidence |
|---|---|---|---|---|
| 1 | 2000 | (E) (iterate-2026-12-05-4-wake-task) Given Leadwright's  | keep |  |
| 2 | 2001 | (E) (iterate-2026-12-05-4-wake-task) Given a create requ | keep |  |
| 3 | 2002 | (E) (iterate-2026-12-05-4-wake-task) Given a claimed wak | keep |  |
| 4 | 2003 | (E) (iterate-2026-12-05-4-wake-task) Given a running wak | keep |  |
| 5 | 2004 | (E) (iterate-2026-12-05-4-wake-task) Given a wake sessio | keep |  |
| 6 | 2005 | (E) (iterate-2026-12-05-4-wake-task) Given a wake task t | keep |  |
| 7 | 2006 | (E) (iterate-2026-12-05-4-wake-task) Given the Leadwrigh | keep |  |

### FR-01.79

| # | Line | Starts with | Verdict | Change and evidence |
|---|---|---|---|---|
| 1 | 2010 | (E) (iterate-2026-12-05-5-go-executes) Given a watcher i | keep |  |
| 2 | 2011 | (E) (iterate-2026-12-05-5-go-executes) Given an answer i | keep |  |
| 3 | 2012 | (E) (iterate-2026-12-05-5-go-executes) Given a proposal  | keep |  |
| 4 | 2013 | (E) (iterate-2026-12-05-5-go-executes) Given a watcher a | keep |  |
| 5 | 2014 | (E) (iterate-2026-12-05-5-go-executes) Given a decision  | keep |  |

### FR-01.80

| # | Line | Starts with | Verdict | Change and evidence |
|---|---|---|---|---|
| 1 | 2018 | (E) (iterate-2026-12-05-9-trust-indicator) Given an assi | keep |  |
| 2 | 2019 | (E) (iterate-2026-12-05-9-trust-indicator) Given any cou | keep |  |

### FR-01.81

| # | Line | Starts with | Verdict | Change and evidence |
|---|---|---|---|---|
| 1 | 2023 | (E) (iterate-2026-12-07-skill-edit) Given an assistant w | keep |  |
| 2 | 2024 | (E) (iterate-2026-12-07-skill-edit) Given a save, when L | keep |  |
| 3 | 2025 | (E) (iterate-2026-12-07-skill-edit) Given the file chang | keep |  |
| 4 | 2026 | (E) (iterate-2026-12-07-skill-edit) Given learnings the  | keep |  |

### FR-01.82

| # | Line | Starts with | Verdict | Change and evidence |
|---|---|---|---|---|
| 1 | 2030 | (E) (iterate-2026-12-07-assistant-work-start) Given an a | keep |  |
| 2 | 2031 | (E) (iterate-2026-12-07-assistant-work-start) Given a re | keep |  |
| 3 | 2032 | (E) (iterate-2026-12-07-assistant-work-start) Given a re | keep |  |
| 4 | 2033 | (E) (iterate-2026-12-07-assistant-work-start) Given a st | keep |  |
| 5 | 2034 | (E) (iterate-2026-12-07-assistant-work-start) Given a st | keep |  |
| 6 | 2035 | (E) (iterate-2026-12-07-assistant-work-start) Given a pr | keep |  |
| 7 | 2036 | (E) (iterate-2026-12-07-assistant-work-ui) Given a task  | keep |  |
| 8 | 2037 | (E) (iterate-2026-12-07-assistant-work-ui) Given a task  | keep |  |
| 9 | 2038 | (E) (iterate-2026-12-07-assistant-work-ui) Given an assi | keep |  |
| 10 | 2039 | (E) (iterate-2026-12-07-assistant-work-ui) Given a propo | keep |  |

## Reviewer disputes

How the voting worked: Opus is the internal reviewer, GPT and GLM answered through the configured external route. GPT's review prompt does not produce yes/no votes; in the last rounds it listed objections only, and a proposal it raised nothing against is counted as agreed.

Applied after the votes: FR-01.02 transcript placement note, FR-01.10 (no Relaunch button), FR-01.21 actions stub, FR-01.28 Codex activation, FR-01.30 error codes, FR-01.66 small screens (GPT's wording), FR-01.71 (A).

Left unchanged:
- 22 test-pointer lines (FR-01.28, FR-01.30), including the two pointers the reviewers agreed on: the F11 criterion-shape check rejects any edit to them. The intended corrections are in the criteria tables.
- FR-01.06 settings: GPT disputed restating the two-tabs promise without proof.
- FR-01.33 lane visibility: Opus and GLM agreed; GPT found the wording could include dismissed or history-only drafts and asked for the exact rule.
- FR-01.10 launch cancel: the code may be the defect.
- Doubt review: Resume on a live task (three criteria), snapshot retention, countersign check and the mail retry count are left unchanged for the owner.

The external code review was sent a compact summary of the changes only, so its notes about missing `keep` verdicts and test results do not apply to this file. Open pull requests checked at the start and before the test run: #716, #715, #713; skipped items are listed above.

## Final review round (orchestrator)

- FR-01.33, campaign status filter criterion: the draft / Start campaign clause was removed again (disputed, still open under campaign-readonly and lane-visibility). Only the all-steps-done clause stays: rewrite, part unsure.
- FR-01.29 note: added the https or localhost condition.
- Open, new: should gitignored files (for example .env) be listed by default when the app is reached remotely (FR-01.19)? Today they are.
- Open, low: FR-01.16 lead-foundation criterion still speaks of an override deferring to bundled actions; FR-01.27 reset text names fewer deletions than the code makes; FR-01.01 uses the same words for board columns and task states.
