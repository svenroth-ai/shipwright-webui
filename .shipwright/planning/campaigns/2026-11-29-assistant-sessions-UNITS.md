# Campaign units: assistant-sessions (shipwright-webui)

Tracked, reviewable copy of the generated campaign definition. The live campaign directory (`.shipwright/planning/iterate/campaigns/assistant-sessions/`) is gitignored by the canonical artifact-ignore block and lives in the campaign worktree `.worktrees/campaign-assistant-sessions`; this file is rendered from it and must be regenerated if a unit changes before the loop starts. Brief: `.shipwright/planning/campaigns/2026-11-29-assistant-sessions-BRIEF.md`.

## Intent

Assistant sessions: an assistant (today a "lead") is one skill plus settings (stage watches/proposes/acts, one wake, a declared output with an approver, roots, budget, status), all Leadwright data lives in one Leadwright-owned file (leadwright.json) written only through a Leadwright CLI, assistant tasks run as normal sessions in a WebUI terminal, and the operator decides with one Approve/Decline/Discuss pattern. Two campaigns with the same slug, one in leadwright and one in shipwright-webui; cross-repo order is enforced by the orchestrator. Brief: .shipwright/planning/campaigns/2026-11-29-assistant-sessions-BRIEF.md. Not in this campaign: unit 13 (triage --by, waits for a shipwright fix and the operator go) and unit 15 (live run with real assistants, with the operator). Code only: no skill is created or adapted and no assistant is set up; the operator creates assistants and skills later through the new wizard. When existing skills are adapted later, they must keep working without Leadwright, and the old version goes to the skills archive first.

## Sub-Iterates

| ID | Slug | Title | Status | Depends On |
|---|---|---|---|---|
| 1 | board-whose-session | Board: whose session, purple pill | pending |  |
| S | spike-server-pty | Spike: server PTY, AskUserQuestion, menu keys, guard without --restricted | pending |  |
| 4A | server-pty-start | Server-side start of a task in a PTY; assistant tool list; guard settings; reaper grace | pending | S |
| 11 | answer-route | Route POST /api/external/tasks/:id/answer, lastInputAt, watchedBy | pending | 4A |
| 14A | org-page | Org page incl. inactive and archived | pending |  |
| 14B | assistant-page | Assistant page (read), control hint, More dialog, skill link | pending |  |
| 6 | approval-route | Approval route through the CLI; trust its approvals with warning | pending | 14B |
| 14D | assistant-item-actions | AssistantItemActions (Approve/Decline/Discuss) in inbox and page | pending | 6 |
| 9A | wizard | New wizard (mockup 9) through the CLI | pending |  |
| 9B | edit-dialogs | Edit dialogs on the assistant page, If-Match / 412; control Fix | pending | 9A, 14B |
| 10 | fold-learnings | Fold learnings: button and inbox reminder | pending | 14B |
| 14C | learning-lines | Edit learning lines through the CLI; retire the generic file PUT | pending | 10, 9B |
| 12 | observer-proposals | Observer proposals in the inbox with AS-19 actions | pending | 14D, 11 |
| 7 | messages-ui | Messages on the assistant pages and as inbox proposals | pending | 14D |


## Sub-Iterate: 1 — Board: whose session, purple pill

Complexity: small

### Scope

AS-3: a board card shows whose session it is (operator or the assistant that created/claims it, from the task's existing lead tag / creator fields) and everything an assistant produced carries the purple pill, in the real app look. The word in the UI is "assistant". Read-only; no new data.
Files likely touched: client/src/components/board/*, client/src/styles/*, tests.

Approved design: mockups: origin/docs/lead-sessions-mockups:.shipwright/planning/campaigns/lead-sessions-mockups/03-board.html

The brief is the real spec: .shipwright/planning/campaigns/2026-11-29-assistant-sessions-BRIEF.md (unit WU 1; read sections 0, 4 first).

Hard rules: never start the Leadwright daemon or a real lead/assistant; never install the session_waiting hook; English only; no Claude-Session trailer. Re-read every cited path:line before relying on it; if the code disagrees with the brief, the code wins and the iterate spec records the gap. Every WebUI → Leadwright call goes through the CLI with the same transport as server/src/core/leadwright-preflight-transport.ts (configured checkout, fail closed when unset); never write Leadwright files directly.

### Acceptance Criteria

- [ ] Given a task created by an assistant, its board card shows the assistant's name with the purple pill.
- [ ] Given an operator task, no pill shows.
- [ ] The pill meets contrast and has an accessible name.

## Sub-Iterate: S — Spike: server PTY, AskUserQuestion, menu keys, guard without --restricted

Complexity: small

### Scope

Answer brief section 8 with real runs before 4A is built (live claude CLI runs are allowed; no daemon, no hook install): (a) start the shipped interactive command template (config/default-actions.json) in a server-side PTY via ptyManager without a browser, then attach a browser and confirm one process, no second --resume; (b) an AskUserQuestion menu in that PTY: which bytes select option n, what free text + Enter does; (c) a `/skill`-first prompt line in an interactive session: is it expanded as the skill?; (d) a PreToolUse guard passed with --settings in a session without --restricted and with the 11-tool list from brief 3b: does it fire on Write?; (e) whether a node spawn of a leadwright CLI script from the server opens a shell window on Windows. Deliver: a findings document in .shipwright/planning/campaigns/assistant-sessions/spike-findings.md with the exact commands, raw observations and a verdict per question, plus any probe script kept under scripts/ (not shipped to users). If a finding disproves an assumption, say which later unit changes and how (the orchestrator adapts the units).
Files likely touched: scripts/spike-*.ts (probe), the findings document, an ADR entry.

The brief is the real spec: .shipwright/planning/campaigns/2026-11-29-assistant-sessions-BRIEF.md (unit WU S; read sections 3, 3b, 8 first).

Hard rules: never start the Leadwright daemon or a real lead/assistant; never install the session_waiting hook; English only; no Claude-Session trailer. Re-read every cited path:line before relying on it; if the code disagrees with the brief, the code wins and the iterate spec records the gap. Every WebUI → Leadwright call goes through the CLI with the same transport as server/src/core/leadwright-preflight-transport.ts (configured checkout, fail closed when unset); never write Leadwright files directly.

### Acceptance Criteria

- [ ] Each of the five questions has a verdict (confirmed / disproved / partial) backed by a recorded raw observation.
- [ ] The findings name every later unit (WU 4A, 11, LW 4B, 4C, 12) whose plan changes because of a verdict.
- [ ] No production code path changes.

## Sub-Iterate: 4A — Server-side start of a task in a PTY; assistant tool list; guard settings; reaper grace

Complexity: medium

### Scope

AS-1, brief 1a and 3b, built on the spike's verdicts: a new route (e.g. `POST /api/external/tasks/:id/start-in-terminal`, claim token like the launch route) that spawns the PTY server-side (ptyManager.spawn) and writes the command after the same prompt-quiet rule client/src/components/terminal/useAutoLaunch.ts uses (move that rule into a shared server module), and mirrors the launchInjectedThisPtyLifetime protection server-side so a browser opened later never launches a second time. For assistant tasks the command carries the tool list Bash, Read, Write, Edit, Glob, Grep, AskUserQuestion, Skill, Task, WebFetch, WebSearch, `--permission-mode dontAsk`, no `--restricted` (server/src/external/launch/claim-executor-permissions.ts lists six today), the guard settings path given by Leadwright (`--settings`), and env LEADWRIGHT_ASSISTANT. The route reports liveness (PTY alive / task done) for LW 4B. Idle reaper (server/src/terminal/idle-reaper.ts:42, 12 h): assistant tasks get a longer grace and an inbox hint before reaping. A gated live test proves a real start in a server PTY.
Files likely touched: server/src/external/launch/*, server/src/terminal/*, client/src/components/terminal/useAutoLaunch.ts, server tests.

The brief is the real spec: .shipwright/planning/campaigns/2026-11-29-assistant-sessions-BRIEF.md (unit WU 4A; read sections 1a, 3, 3b, 8 first).

Hard rules: never start the Leadwright daemon or a real lead/assistant; never install the session_waiting hook; English only; no Claude-Session trailer. Re-read every cited path:line before relying on it; if the code disagrees with the brief, the code wins and the iterate spec records the gap. Every WebUI → Leadwright call goes through the CLI with the same transport as server/src/core/leadwright-preflight-transport.ts (configured checkout, fail closed when unset); never write Leadwright files directly.

### Acceptance Criteria

- [ ] Given a valid claim token, the route starts the task in a server PTY and a browser opening it later attaches to the same process without launching again.
- [ ] Given an assistant task, the launched command carries the 11 tools, dontAsk, the given --settings path and LEADWRIGHT_ASSISTANT, and no --restricted.
- [ ] Given an invalid or missing claim token, the route refuses with 401/403 and starts nothing.
- [ ] Given an assistant PTY idle past the normal limit, it is not reaped before its longer grace, and an inbox hint appears first.

## Sub-Iterate: 11 — Route POST /api/external/tasks/:id/answer, lastInputAt, watchedBy

Complexity: medium

### Scope

Brief 4a in full: the route is called only by the daemon (daemon token); the task → observer mapping (watchedBy) is read from a file only the operator writes; turnRef compared against the current JSONL (409 if anything moved); pty-manager records lastInputAt from the writer (409 "operator is typing" within 30 s); menus answered by option number only when the answer equals an option, otherwise 409; origin prefix "(from <assistant>) "; text sanitised (strip ESC, \x03, interior \r), bracketed paste, length cap, exactly one trailing \r; every 409 carries a reason; every send is audited and shown as one line in the target task's Mission activity. Reuse the write mechanism of server/src/core/codex-task-watcher.ts:272-283. The inbox never writes into a session (inbox-no-writepath stays).
Files likely touched: server/src/external/tasks/* (new route), server/src/terminal/pty-manager.ts, client Mission activity, tests.

The brief is the real spec: .shipwright/planning/campaigns/2026-11-29-assistant-sessions-BRIEF.md (unit WU 11; read sections 4a first).

Hard rules: never start the Leadwright daemon or a real lead/assistant; never install the session_waiting hook; English only; no Claude-Session trailer. Re-read every cited path:line before relying on it; if the code disagrees with the brief, the code wins and the iterate spec records the gap. Every WebUI → Leadwright call goes through the CLI with the same transport as server/src/core/leadwright-preflight-transport.ts (configured checkout, fail closed when unset); never write Leadwright files directly.

### Acceptance Criteria

- [ ] Given the operator typed within the last 30 s, the route answers 409 with reason typing and writes nothing.
- [ ] Given a turnRef that no longer matches the JSONL, the route answers 409 with reason turn-moved.
- [ ] Given text with ESC and Ctrl-C bytes, what reaches the PTY is sanitised bracketed paste with one trailing carriage return.
- [ ] Given a caller without the daemon token or a task not watched by that assistant, the route refuses and writes nothing.

## Sub-Iterate: 14A — Org page incl. inactive and archived

Complexity: medium

### Scope

AS-8 and AS-18 UI (mockup 6): org chart on `--g100` so white nodes stand out; the operator as the top node in the same style; node: name, stage, state, one line (no output text); whole row clickable; inactive grey dashed; a link "n archived assistants" with the archived list, each with Restore (calls `leadwright state restore`); subscribers of an inactive assistant show "wakes on an inactive assistant". Data comes from `leadwright state list` via the CLI transport. Builds on the existing client/src/pages/OrgPage.tsx and client/src/components/org/OrgChart.tsx.
Files likely touched: client/src/pages/OrgPage.tsx, client/src/components/org/*, server/src/external/org/* (CLI-backed read route), tests.

Approved design: mockups: origin/docs/lead-sessions-mockups:.shipwright/planning/campaigns/lead-sessions-mockups/06-org.html

Cross-repo wait (enforced by the orchestrator, brief section 10): LW unit 0A merged (state list / restore CLI). Read that contract from leadwright's merged origin/main, never from the brief alone.

The brief is the real spec: .shipwright/planning/campaigns/2026-11-29-assistant-sessions-BRIEF.md (unit WU 14A; read sections 1, 2, 4 (AS-8, AS-18) first).

Hard rules: never start the Leadwright daemon or a real lead/assistant; never install the session_waiting hook; English only; no Claude-Session trailer. Re-read every cited path:line before relying on it; if the code disagrees with the brief, the code wins and the iterate spec records the gap. Every WebUI → Leadwright call goes through the CLI with the same transport as server/src/core/leadwright-preflight-transport.ts (configured checkout, fail closed when unset); never write Leadwright files directly.

### Acceptance Criteria

- [ ] Given an inactive assistant, it is grey dashed in the tree.
- [ ] Given an archived assistant, it is missing from the chart, listed under archived, and Restore brings it back grey.
- [ ] Given leadwright is not configured, the page shows the named not-configured state instead of an empty chart.

## Sub-Iterate: 14B — Assistant page (read), control hint, More dialog, skill link

Complexity: medium

### Scope

AS-9 (mockup 7), read-only part: header = the skill; the skill name is the link and opens the SKILL.md read-only in client/src/components/org/OrgDocViewerModal.tsx via `leadwright skill show`; no "Open SKILL.md" button and no "Edit its job" in the header; the single Edit and the per-row settings Edits are placed but wired in WU 9B; control hint "Better put the skill under control" from `leadwright skill control-status` (its Fix is wired in 9B); Settings rows; Doing now; Waiting for you (placeholder for AS-19 until 14D, opening the session in the terminal like the inbox); What it learned (+ Fold placeholder for WU 10); What it finished: the last 5 + "More…" opens a dialog with all. Phone layout with a back arrow in the header.
Files likely touched: client/src/pages/ (assistant page), client/src/components/org/*, server CLI-backed read routes, tests.

Approved design: mockups: origin/docs/lead-sessions-mockups:.shipwright/planning/campaigns/lead-sessions-mockups/07-assistant.html

Cross-repo wait (enforced by the orchestrator, brief section 10): LW units 0B and 8 merged (skill show, control-status). Read that contract from leadwright's merged origin/main, never from the brief alone.

The brief is the real spec: .shipwright/planning/campaigns/2026-11-29-assistant-sessions-BRIEF.md (unit WU 14B; read sections 2 (decision 3, 7), 4 (AS-9), 6 first).

Hard rules: never start the Leadwright daemon or a real lead/assistant; never install the session_waiting hook; English only; no Claude-Session trailer. Re-read every cited path:line before relying on it; if the code disagrees with the brief, the code wins and the iterate spec records the gap. Every WebUI → Leadwright call goes through the CLI with the same transport as server/src/core/leadwright-preflight-transport.ts (configured checkout, fail closed when unset); never write Leadwright files directly.

### Acceptance Criteria

- [ ] Given 12 outputs, the page shows 5 and the More dialog shows 12.
- [ ] Given a click on the skill name, the SKILL.md opens read-only in the existing viewer.
- [ ] Given a skill not under control, the hint shows; given one under control, it does not.

## Sub-Iterate: 6 — Approval route through the CLI; trust its approvals with warning

Complexity: medium

### Scope

AS-15 WebUI side: a server route that performs the operator's approve / reject (with reason) / confirm through `leadwright output ...` with the local token as operator identity, mapping the CLI's conflict and refusal exits to HTTP codes; on the assistant page, per approver pair, a "Trust its approvals" switch that only the operator can toggle and that shows the CLI's warning when fewer than 10 approvals were confirmed unchanged (no block).
Files likely touched: server/src/external/org/* or a new outputs route, client assistant page, tests.

Approved design: mockups: origin/docs/lead-sessions-mockups:.shipwright/planning/campaigns/lead-sessions-mockups/07-assistant.html

Cross-repo wait (enforced by the orchestrator, brief section 10): LW unit 6 merged (output approve/reject/confirm and trust CLI). Read that contract from leadwright's merged origin/main, never from the brief alone.

The brief is the real spec: .shipwright/planning/campaigns/2026-11-29-assistant-sessions-BRIEF.md (unit WU 6; read sections 2 (decision 8, 11), 4 (AS-15), 5b first).

Hard rules: never start the Leadwright daemon or a real lead/assistant; never install the session_waiting hook; English only; no Claude-Session trailer. Re-read every cited path:line before relying on it; if the code disagrees with the brief, the code wins and the iterate spec records the gap. Every WebUI → Leadwright call goes through the CLI with the same transport as server/src/core/leadwright-preflight-transport.ts (configured checkout, fail closed when unset); never write Leadwright files directly.

### Acceptance Criteria

- [ ] Given Approve on a proposed output, the route calls the CLI once and the output reads approved.
- [ ] Given the CLI refuses, the route returns the CLI's reason and nothing changes.
- [ ] Given fewer than 10 unchanged confirmations, switching trust on shows the warning and still succeeds.

## Sub-Iterate: 14D — AssistantItemActions (Approve/Decline/Discuss) in inbox and page

Complexity: medium

### Scope

AS-19: one shared component `AssistantItemActions` with light and dark tone, used in the inbox row, the inbox detail sheet and under "Waiting for you" on the assistant page, always visible (like reminders: `.inbox-row.is-rem .triage-row-actions{visibility:visible}` in the compiled app.css), also on a phone. Approve and Decline (with reason) go through the WU 6 route; Discuss opens the session the entry came from in the terminal. Inbox and page never write into a session; `inbox-no-writepath` stays. Ordinary session questions keep "Answer in the terminal" (client/src/pages/inbox/InboxResumeButton.tsx).
Files likely touched: client/src/components/ (new AssistantItemActions), client/src/pages/inbox/*, assistant page, tests.

Approved design: mockups: origin/docs/lead-sessions-mockups:.shipwright/planning/campaigns/lead-sessions-mockups/01-inbox.html, 07-assistant.html

The brief is the real spec: .shipwright/planning/campaigns/2026-11-29-assistant-sessions-BRIEF.md (unit WU 14D; read sections 2 (decision 1), 4 (AS-19) first).

Hard rules: never start the Leadwright daemon or a real lead/assistant; never install the session_waiting hook; English only; no Claude-Session trailer. Re-read every cited path:line before relying on it; if the code disagrees with the brief, the code wins and the iterate spec records the gap. Every WebUI → Leadwright call goes through the CLI with the same transport as server/src/core/leadwright-preflight-transport.ts (configured checkout, fail closed when unset); never write Leadwright files directly.

### Acceptance Criteria

- [ ] Given a content plan waits, inbox and assistant page show the same three buttons; Approve sets approved and nothing is typed into any session.
- [ ] Given Discuss, exactly that entry's session opens.
- [ ] Given an ordinary session question, only Answer in the terminal shows.

## Sub-Iterate: 9A — New wizard (mockup 9) through the CLI

Complexity: medium

### Scope

AS-13: replace the lead wizard (client/src/components/wizard/LeadSetupWizard/LeadSetupWizard.tsx, route org/new-lead in client/src/router.tsx) with the five-step wizard of mockup 9 in the existing wizard shell (.wz, StepDots, FlightPlanRail): (1) what should it do; (2) pick a skill or a new one; (3) skill check as a task (`leadwright skill check-task create`), result in the skill-check format: purpose (max 80 words), CAP-n (1-5), SCN-n (1-5), NG-n (up to 5, the operator ticks which stay), plus what it changed; (4) wake (schedule or event from `leadwright wake options`), output, stage (default watches), approver (greyed in watches, default you); (5) name, place, roots, budget. Finish = `leadwright state create`. No default charter is written any more; the commit-writes path is no longer used by the wizard.
Files likely touched: client/src/components/wizard/LeadSetupWizard/* (replaced), client/src/router.tsx, server/src/external/org/* (CLI-backed routes), tests.

Approved design: mockups: origin/docs/lead-sessions-mockups:.shipwright/planning/campaigns/lead-sessions-mockups/09-new-assistant.html

Cross-repo wait (enforced by the orchestrator, brief section 10): LW unit 9 merged (create, wake options, check-task CLI). Read that contract from leadwright's merged origin/main, never from the brief alone.

The brief is the real spec: .shipwright/planning/campaigns/2026-11-29-assistant-sessions-BRIEF.md (unit WU 9A; read sections 1.5, 4 (AS-13), 6 first).

Hard rules: never start the Leadwright daemon or a real lead/assistant; never install the session_waiting hook; English only; no Claude-Session trailer. Re-read every cited path:line before relying on it; if the code disagrees with the brief, the code wins and the iterate spec records the gap. Every WebUI → Leadwright call goes through the CLI with the same transport as server/src/core/leadwright-preflight-transport.ts (configured checkout, fail closed when unset); never write Leadwright files directly.

### Acceptance Criteria

- [ ] Given proposes and wake Content plan approved — Content planner, the created assistant is in proposes with wake.event {type: output_approved, from: content-planner} and approver you.
- [ ] Given watches, the approver field is greyed and not sent.
- [ ] Given the skill check task has not finished, step 3 shows it running and the wizard cannot finish.

## Sub-Iterate: 9B — Edit dialogs on the assistant page, If-Match / 412; control Fix

Complexity: medium

### Scope

AS-14: every setting on the assistant page has an Edit that opens the same wizard step as a dialog (job/skill → skill check, approver, wake + output, stage switchable directly, roots, budget, status). Writes go through `leadwright state update --if-match <rev>`; a conflict shows 412 with the new state. A skill change always runs through the skill check. The single header Edit opens the skill step. The control hint's Fix starts the skill-check task with control on.
Files likely touched: client assistant page, client/src/components/wizard/*, server CLI-backed routes, tests.

Approved design: mockups: origin/docs/lead-sessions-mockups:.shipwright/planning/campaigns/lead-sessions-mockups/07-assistant.html, 09-new-assistant.html

The brief is the real spec: .shipwright/planning/campaigns/2026-11-29-assistant-sessions-BRIEF.md (unit WU 9B; read sections 4 (AS-14, AS-9), 6 first).

Hard rules: never start the Leadwright daemon or a real lead/assistant; never install the session_waiting hook; English only; no Claude-Session trailer. Re-read every cited path:line before relying on it; if the code disagrees with the brief, the code wins and the iterate spec records the gap. Every WebUI → Leadwright call goes through the CLI with the same transport as server/src/core/leadwright-preflight-transport.ts (configured checkout, fail closed when unset); never write Leadwright files directly.

### Acceptance Criteria

- [ ] Given the operator changes the wake and a second writer was faster, the dialog shows 412 and the new state.
- [ ] Given a skill change, the save happens only after the skill check result is accepted.
- [ ] Given Fix on the control hint, a skill-check task with control on is created.

## Sub-Iterate: 10 — Fold learnings: button and inbox reminder

Complexity: small

### Scope

AS-16 WebUI side: the Fold button under What it learned calls `leadwright learning fold`; nothing folds automatically; the inbox shows a reminder for an assistant whose list has 5 or more unfolded lines (from `learning list`).
Files likely touched: client assistant page, client inbox, server CLI-backed route, tests.

Approved design: mockups: origin/docs/lead-sessions-mockups:.shipwright/planning/campaigns/lead-sessions-mockups/07-assistant.html, 01-inbox.html

Cross-repo wait (enforced by the orchestrator, brief section 10): LW unit 10 merged (learning list/fold CLI). Read that contract from leadwright's merged origin/main, never from the brief alone.

The brief is the real spec: .shipwright/planning/campaigns/2026-11-29-assistant-sessions-BRIEF.md (unit WU 10; read sections 2 (decision 10), 4 first).

Hard rules: never start the Leadwright daemon or a real lead/assistant; never install the session_waiting hook; English only; no Claude-Session trailer. Re-read every cited path:line before relying on it; if the code disagrees with the brief, the code wins and the iterate spec records the gap. Every WebUI → Leadwright call goes through the CLI with the same transport as server/src/core/leadwright-preflight-transport.ts (configured checkout, fail closed when unset); never write Leadwright files directly.

### Acceptance Criteria

- [ ] Given 5 unfolded lines, the inbox shows the reminder; given 4, it does not.
- [ ] Given Fold, the list reads folded after the CLI call.

## Sub-Iterate: 14C — Edit learning lines through the CLI; retire the generic file PUT

Complexity: medium

### Scope

AS-11: edit and remove learning lines on the assistant page through `leadwright learning edit|remove --if-match`, 412 on conflict. After this, no client code writes Leadwright files through `PUT /api/external/org/file` (server/src/external/org/file-write.ts) or commit-writes.ts: grep every caller (direct calls, string literals, tests, mocks) and remove the routes, or keep only a part still needed with a recorded reason.
Files likely touched: client assistant page, server/src/external/org/file-write.ts, server/src/external/org/commit-writes.ts, tests.

Approved design: mockups: origin/docs/lead-sessions-mockups:.shipwright/planning/campaigns/lead-sessions-mockups/07-assistant.html

The brief is the real spec: .shipwright/planning/campaigns/2026-11-29-assistant-sessions-BRIEF.md (unit WU 14C; read sections 4, 5b first).

Hard rules: never start the Leadwright daemon or a real lead/assistant; never install the session_waiting hook; English only; no Claude-Session trailer. Re-read every cited path:line before relying on it; if the code disagrees with the brief, the code wins and the iterate spec records the gap. Every WebUI → Leadwright call goes through the CLI with the same transport as server/src/core/leadwright-preflight-transport.ts (configured checkout, fail closed when unset); never write Leadwright files directly.

### Acceptance Criteria

- [ ] Given a stale line, the edit shows 412 with the current lines.
- [ ] Given a removal, the audit names the operator.
- [ ] No remaining caller writes under leadsRoot through the generic file PUT.

## Sub-Iterate: 12 — Observer proposals in the inbox with AS-19 actions

Complexity: medium

### Scope

AS-6 WebUI side: an observer's proposed answer appears in the inbox linked to the target question (targetTaskId + turnRef in the lead_question carrier, server/src/external/inbox/_lead.ts), row text "Proposed: <answer>", with AssistantItemActions; Approve wakes the observer, which sends through the 11 route (the inbox itself never sends); when the target question is gone (answered in the terminal, turn moved) the proposal shows "Already answered in the terminal, nothing sent" and its buttons go away. aria-describedby links the proposal to its question.
Files likely touched: server/src/external/inbox/*, client/src/pages/inbox/*, tests.

Approved design: mockups: origin/docs/lead-sessions-mockups:.shipwright/planning/campaigns/lead-sessions-mockups/01-inbox.html, 02-session.html

Cross-repo wait (enforced by the orchestrator, brief section 10): LW unit 12 merged (proposal marker shape). Read that contract from leadwright's merged origin/main, never from the brief alone.

The brief is the real spec: .shipwright/planning/campaigns/2026-11-29-assistant-sessions-BRIEF.md (unit WU 12; read sections 4 (AS-6, AS-19), 4a first).

Hard rules: never start the Leadwright daemon or a real lead/assistant; never install the session_waiting hook; English only; no Claude-Session trailer. Re-read every cited path:line before relying on it; if the code disagrees with the brief, the code wins and the iterate spec records the gap. Every WebUI → Leadwright call goes through the CLI with the same transport as server/src/core/leadwright-preflight-transport.ts (configured checkout, fail closed when unset); never write Leadwright files directly.

### Acceptance Criteria

- [ ] Given a proposal for a question still open, the inbox shows it with Approve, Decline, Discuss.
- [ ] Given the question was answered in the terminal, the proposal shows already answered and no buttons.
- [ ] Given Approve, nothing is written into the session by the WebUI.

## Sub-Iterate: 7 — Messages on the assistant pages and as inbox proposals

Complexity: small

### Scope

AS-17 WebUI side: messages between assistants appear on both assistant pages under Doing now (from `leadwright message list`); a message from a sender in proposes appears in the inbox as a proposal with AssistantItemActions; round 4 of a pair and topic appears in the inbox.
Files likely touched: client assistant page, client inbox, server CLI-backed routes, tests.

Approved design: mockups: origin/docs/lead-sessions-mockups:.shipwright/planning/campaigns/lead-sessions-mockups/07-assistant.html, 01-inbox.html

Cross-repo wait (enforced by the orchestrator, brief section 10): LW unit 7 merged (message list/approve CLI). Read that contract from leadwright's merged origin/main, never from the brief alone.

The brief is the real spec: .shipwright/planning/campaigns/2026-11-29-assistant-sessions-BRIEF.md (unit WU 7; read sections 4 (AS-17, AS-19) first).

Hard rules: never start the Leadwright daemon or a real lead/assistant; never install the session_waiting hook; English only; no Claude-Session trailer. Re-read every cited path:line before relying on it; if the code disagrees with the brief, the code wins and the iterate spec records the gap. Every WebUI → Leadwright call goes through the CLI with the same transport as server/src/core/leadwright-preflight-transport.ts (configured checkout, fail closed when unset); never write Leadwright files directly.

### Acceptance Criteria

- [ ] Given a message between two assistants, both pages list it under Doing now.
- [ ] Given a proposed message, the inbox shows it with the three actions and Approve sends nothing from the WebUI itself.
