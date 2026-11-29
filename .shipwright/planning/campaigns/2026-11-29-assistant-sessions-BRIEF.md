# Campaign brief: assistant sessions (`assistant-sessions`, repos `leadwright` + `shipwright-webui`)

Date: 2026-11-29 · Status: **rev 3** (rev 1 revised after three Opus plan reviews and the operator's decisions of
2026-11-29, section 2b; rev 3 applies the Opus validation pass of rev 2), campaign definition only, nothing built · Branch strategy: `serial` in both repos.
This file is identical in both repos (`.shipwright/planning/campaigns/2026-11-29-assistant-sessions-BRIEF.md`).
It is the English translation of the operator-approved private spec (leadwright `spec/lead-sessions-spec.md`, round 8,
gitignored) plus the binding operator decisions. Where this brief and a unit file disagree, this brief wins; where
this brief and the code disagree, **the code wins and the unit records the gap** (every `path:line` below was read on
2026-11-28/29 and must be re-read before it is relied on).

Repos: **LW** = leadwright, **WU** = shipwright-webui. Two campaigns, one per repo, both slug `assistant-sessions`,
run together as **one campaign run** (operator decision, no phase split). Approved mockups: WU folder
`.shipwright/planning/campaigns/lead-sessions-mockups/` (PR #639; until it merges read them with
`git show origin/docs/lead-sessions-mockups:<path>`). Pages: `01-inbox`, `02-session`, `03-board`, `04-campaign`,
`05-triage`, `06-org`, `07-assistant`, `08-recorded`, `09-new-assistant`, plus `frames/`.

## 0. Words

In every UI a lead is called an **assistant**; identifiers in code may keep `lead`. **Skill** = the job (`SKILL.md`
plus scripts). **Output** = the one thing an assistant hands on. **Approver** = who approves an output: the operator
("you") or the assistant directly above it. **Wake** = a schedule or an event. **Tick** = the internal one-minute
check, pure code, never shown in the UI. **Stage** = `watches` / `proposes` / `acts`. **Status** = `active` /
`inactive` / `archived`. **Message** = one assistant writing to another (AS-17). **Item** = one entry waiting for the
operator (section 5a). **Operator secret** / **daemon token** = the two credentials of section 5c. Everything an
assistant produced carries a **purple pill**.

## 1. The model

1. An assistant is **one skill plus settings**. The SKILL.md is the job; the charter is dropped. `principal.md` applies
   to all assistants.
2. Settings: name and place in the org chart (`reports_to`; `manages` is derived, never stored), stage, wake
   (mandatory, exactly one), declared output, approver, read roots, write roots, budget, status; plus the learnings
   list. **No projects**: an assistant is not attached to a project; its roots say what it may read and write. Its
   working directory for beats and tasks is its own working folder `<leadsRoot>/<id>/work/` (replaces
   `leadProjectRoots`).
3. Stage is chosen at creation, default `watches`.
4. Approver is a field on every assistant. Greyed out in `watches`. Default "you" in `proposes`. In `acts` an
   assistant may do everything **except approve its own output**. v1: approver = "you" or the direct superior
   (`reports_to`). An assistant's approval reaches the operator first as an item; per pair the operator can switch on
   "trust its approvals".
5. Wake: a schedule, or one event from a picker: the declared outputs of all other assistants ("Content plan approved
   — Content planner") plus fixed events (triage entry arrives, campaign stops, watched session stops, task done,
   **a watched file or folder changed** — `file_changed` with the paths on the record, the content-lead sync wake of
   today's `leadWatchPaths`).
6. Assistants write to each other (AS-17): **store and wake only**. The message is stored in `leadwright.json` and
   the recipient is woken. A message is never typed into a running session. Two paths, because a **beat cannot call
   the CLI** (`claude --restricted`, no Bash: LW `lib/lead-spawn-tool-allowlist.ts`): in a **beat** the daemon puts
   the unread messages into the context packet and marks them read after the beat; in a **task** the session reads
   them with `"$LEADWRIGHT_CLI" message list --unread`. See 5b for how beats act.
7. Status: `inactive` = no wakes, grey in the org chart; `archived` = gone from the org chart, history kept,
   restorable (AS-18).
8. **All Leadwright data belongs to Leadwright** (section 5): one JSON file with assistants, outputs, messages, items,
   watch assignments and runtime counters. The WebUI **reads** it directly (validated by a vendored schema) and
   **writes** it only through the Leadwright CLI; skills read and set output status only through the CLI, never
   through a product-specific field.
9. Chains come from output + wake. All work runs as tasks on the board (AS-1).

Later, orientation only, **do not build**: a PO assistant, a determinism campaign watcher.

### 1a. Mapping onto the code today

| Today | Where (re-read) | New |
|---|---|---|
| Lead fields incl. `charter_path`, `triggers`, `budget`, `projects` (min 1), `allowed_skills` (min 1), `escalation_target`, `paused`; also `domain` (the id), `learnings_path`, `max_concurrent_tasks`, `allowed_tools`, `model` | LW `lib/org-chart-schema.ts:90-145` | `skill` (one) instead of `allowed_skills`; `charter_path` and `projects` dropped; `escalation_target` becomes `approver`; `paused` becomes `status`; new `wake`, `output`, `stage`. Fields the spec does not name (`learnings_path`, `max_concurrent_tasks`, `allowed_tools`, `model`) are **carried over unchanged** unless a unit decides otherwise and records why |
| `triggers`: `cron` mandatory, `on` min 1 | LW `lib/org-chart-schema.ts:52-57` | `wake`: exactly one of `schedule` / `event` |
| Paused: tick aborts | LW `daemon/tick.ts:108` | `status != active` → no beat |
| Context packet and drift hash carry the charter | LW `lib/context-packet.ts:109,150-151,222,263`, `lib/config-hash.ts:32,41` | the SKILL.md |
| Charter validation, four authority bands (FR-04.13) | LW `lib/charter-validate.ts:1-12` | dropped, FR-04.13 superseded |
| Twelve per-lead daemon-config keys: `shadowLeads`, `draftLeads`, `leadReadRoots`, `leadWriteRoots`, `leadSyncReadRoots`, `leadReadableProjects`, `leadProjectRoots`, `leadActionIds`, `leadPluginDirs`, `leadWatchPaths`, `leadEventBeatMinGapMs`, `leadBeatTimeoutMs` | LW `daemon/config.ts:51-161`, `daemon/config-coupling.ts:155-184` | removed from the daemon config; what survives lives on the assistant record (LW 0A1/0A2 decide each key's fate, section 5d). **Not migrated** (section 2b) |
| Stage derived from lists: `stageRestrictedLeads`, `isDraftOnlyLead`; a lead in no list is full | LW `daemon/config-lead-access.ts:42-48,72-79` | `stage` on the record; missing = watches (LW 0A1) |
| `orgChartPath` readers | LW `daemon/{config,config-coupling,config-lead-access,index,scheduler,scheduler-startup-checks,setup-preflight-input-contract,setup-preflight-io,setup-preflight-org-layout,setup-preflight-types}.ts`, `lib/{hook-shadow-config,hook-write-effect-exceptions,org-layout-checks,org-reserved-names}.ts`, `scripts/check-setup.ts` | all read `leadwright.json`; `orgChartPath` becomes optional and unused (LW 0A1/0A2) |
| Org data under `leadsRoot`, default `~/.claude/leads`; `<leadsRoot>/daemon-config.json`; per lead `audit.jsonl`, `beat-register.json` | LW `lib/leads-root.ts:64`, `lib/daemon-config-discovery.ts:8`, `lib/audit-append.ts:4`, `lib/beat-register.ts:2` | plus `<leadsRoot>/leadwright.json` |
| Tick, log line, min interval, re-read; event gap `eventBeatMinGapMs` (default 10 min) + per-lead override | LW `daemon/config.ts:30-31,114,152-154`, `daemon/tick.ts:124-132`, `daemon/scheduler.ts:149,267` | 60 s internal, no log line on `not-due`, one global minimum gap of 1 min, re-read every tick (LW 2) |
| Pending triggers (event → beat) | LW `lib/pending-triggers.ts`, `daemon/tick-cause.ts` | carries `output_approved` with a durable consumed marker (LW 2) |
| Lead wizard (builds a default charter) | WU `client/src/components/wizard/LeadSetupWizard/LeadSetupWizard.tsx:20-57`, route `org/new-lead` `client/src/router.tsx:53-55` | new wizard (AS-13) |
| Daemon starts tasks headless (`spawn` detached, `stdio:"ignore"`, env `LEADWRIGHT_NO_SESSION_HOOK=1`) | LW `lib/lead-task-launch.ts:120-123` | AS-1 (LW 4B) |
| Claim starts: fixed tool list, `dontAsk`, no `--restricted`; claim gate allows a task with no claim on record | WU `server/src/external/launch/claim-executor-permissions.ts:1-111`, `external/launch/claim-holder-gate.ts:77-79` | section 3b; the assistant start route refuses unclaimed tasks (WU 4A1) |
| PTY is a shell, the browser types `claude` into it; prompt-quiet rule and `launchInjectedThisPtyLifetimeRef` live in the client; reaper after 12 h; no last-input time | WU `server/src/terminal/routes.ts:199`, `terminal/idle-reaper.ts:42`, `terminal/pty-manager.ts:260,920-938`, `client/src/components/terminal/useAutoLaunch.ts:86,106` | AS-1, 4a (WU 4A1/4A2, 11) |
| Inbox `lead_question`, answered by PATCH `poFeedback` | WU `server/src/external/inbox/_lead.ts:1-50` | stays for legacy lead questions only; everything new comes from the items list (section 5a) |
| Codex watcher writes into a session via `ptyManager.write` | WU `server/src/core/codex-task-watcher.ts:272-283` | mechanism for 4a (watcher answers only) |
| WU reads LW files directly in ~16 server modules: `external/org/{_helpers,beat-register-health,charter-authority-read,commit,daemon-config-read,domains,file-read,lead-question-threads,leadwright-proposal-merge,org-chart-full-read,org-chart-lookup,org-chart,routes}.ts`, `routes/{org,org-inventory-composite,org-leads-composite}.ts`; vendored schemas `server/src/vendor/leadwright/{org-chart,preflight-input}.schema.json`, drift test `server/src/types/leadwright-schema-drift.test.ts` | WU | readers move to `leadwright.json` (WU B1) |
| WU writes LW files directly: `PUT /api/external/org/file` (`external/org/file-write.ts`), lead creation `external/org/commit-writes.ts` (charter → daemon-config → org-chart under a lock), `countersign-core.ts`, `reject-core.ts`, `audit-append.ts`, `beat-register-release*.ts` | WU `server/src/external/org/` | frozen or moved to the CLI (WU B2, 14C) |
| WU spawns a leadwright script from a configured checkout (`leadwrightCheckoutRoot`, Windows-safe `core/win32-spawn.ts`, fail-closed when unset); **ignores the exit code when stdout parses** | WU `server/src/config.ts:101-110`, `server/src/core/leadwright-preflight-transport.ts:139-158` | the precedent for every WU → LW CLI call; must respect exit codes (WU B2) |
| WU store: `schemaVersion: 4`, loader accepts v1-v4, proper-lockfile, re-read + merge under lock, tmp+rename | WU `server/src/core/sdk-sessions-store.ts:4-20,253` | same pattern for `leadwright.json` |
| LW atomic write and file locks | LW `lib/atomic-write.ts`, `lib/file-locks.ts` | reuse |

## 2. Binding operator decisions

### 2a. Earlier rounds (2026-11-29, still binding unless 2b changes them)

1. One pattern for everything an assistant wants from the operator: **Approve, Decline, Discuss**, identical in the
   inbox and on the assistant page (AS-19). Only ordinary session questions keep "Answer in the terminal".
2. Org chart on a light grey surface (`--g100`).
3. Assistant page: the skill name is the link to the SKILL.md (read view); a single Edit opens the wizard's skill step.
4. Stage chosen at creation, default watches. Approver on every assistant; never its own approval, not even in acts.
5. Assistants message each other, as a path of its own (now store + wake only, 2b). Status inactive / archived.
6. "Approved" is not a Supabase status but Leadwright-owned state (section 5).
7. **No dependency between acts and Control**: only a hint "Better put the skill under control" with a Fix action,
   never a block.
8. "Trust its approvals" per pair, only the operator switches it; a warning when fewer than 10 approvals were
   confirmed unchanged, no hard block.
9. Write guard as in 3b.
10. Minimum interval 1 min (also the minimum gap between two beats of one assistant); fold learnings only on the
    operator's click, the inbox reminds from 5 lines; "you are typing" = input within the last 30 s.
11. ~~Self-approval soft in v1~~ — **replaced by 2b.3** (hard operator boundary in this campaign).
12. **One file** `leadwright.json` with **one lock**.
13. Restore from archive: as `inactive` with the old stage; the operator switches it active. When the old stage is
    above watches, the confirmation shows the stage and the assistant's subscribers.
14. Also binding: one session per campaign; sessions start without the operator; "all assistants" needs the
    operator's OK; learning lines with If-Match; evidence quote; one skill per assistant; tick every minute is code
    only; the inbox never sends, the assistant sends after the operator's approval; triage merge = amend + dismiss;
    tools AskUserQuestion, Skill, Task, Web; campaign answers in the terminal; wizard and edit use the same fields;
    skill-check stays independent; fold the learnings list.

### 2b. Operator decisions after the plan review (2026-11-29, binding)

1. **One campaign run**, everything together (no phase split).
2. **No data migration.** There is no live leadsRoot on the operator's machine. Leadwright starts clean with
   `leadwright.json`. There is no `state migrate` command and no migration acceptance criterion anywhere. Per-lead
   legacy keys are **removed** from the daemon config and the org chart, not mapped; when one is present the
   pre-flight reports a clear finding naming the key and "moved to leadwright.json". Until the WU bridge (WU B2) has
   merged, LW tolerates legacy keys with a **warning** finding (not an error), so the WU side is not broken mid-run.
3. **Hard operator approval boundary in this campaign**: an operator secret held only by the WebUI server process,
   stored outside leadsRoot and every read root, never exported into any PTY env (section 5c). CLI operator-only
   actions (approve or confirm as operator, decline as operator, trust switch, `watch set|clear`, stage change,
   status change, restore) require it; the CLI default is **deny**. The WU approve / start / answer routes require
   the operator secret (browser path, server-side) or the daemon token (daemon path).
4. **Web tools (WebFetch, WebSearch) stay always on** for assistant tasks. Prompt injection and exfiltration through
   web content in a session with Bash is recorded as an **accepted residual risk** in an ADR (WU 4A1 writes it; LW 4C
   cites it).
5. **Assistant-to-assistant messages: store + wake only.** The recipient reads them through the CLI at the start of
   its beat or task. No injection into a running session through the answer route; that route serves the watcher
   only.

## 3. Skill, stages, tools

- Beat: `claude --restricted`, read/write tools, guard via `--settings` (LW `lib/lead-spawn.ts:93,250`); the packet
  carries the SKILL.md. An assistant **task** starts with the skill as the first prompt line `[CLI behaviour —
  verified by the spike, WU unit S]`.
- No assistant changes its own skill, settings, stage or status, and none approves its own output.

### 3a. Stages

| Stage | May | Approver |
|---|---|---|
| watches | read and learn; no card, no claim | greyed out |
| proposes | items into the inbox; output only as `proposed` | default you |
| acts | create and claim tasks (max 5 created per beat); answer a watched session; send messages | you or superior, never itself |

Today a lead in no list is full (LW `daemon/config-lead-access.ts:42-48`). New: `stage` on the record; **missing
means watches**; there is no migration to `acts`. The stage → access wiring (the record's stage replaces the lists in
`stageRestrictedLeads`/`isDraftOnlyLead` and in both guards, `daemon/config-lead-access.ts:72-79`) lands in **LW 0A1**,
together with the cutover, so no intermediate commit leaves a record-`watches` assistant with full access. Control
hint (decision 7).

### 3b. Tools and write guard

Tool list of an assistant task: Bash, Read, Write, Edit, Glob, Grep, AskUserQuestion, Skill, Task, WebFetch,
WebSearch, `--permission-mode dontAsk`, without `--restricted` (WU `claim-executor-permissions.ts:35-47,82-89` today
lists only the first six). Web tools are always on (2b.4).

Session environment (WU 4A1 sets it on the PTY spawn, never by typing): `LEADWRIGHT_CLI` (absolute `tsx` plus the CLI
script path, so prompts and the closing step call `"$LEADWRIGHT_CLI"`), `LEADWRIGHT_LEADS_ROOT`, `LEADWRIGHT_CONFIG`,
`LEADWRIGHT_TASK_ID`, and `LEADWRIGHT_NO_SESSION_HOOK=1` (as `lib/lead-task-launch.ts:120-123` does today) **except**
for a task the operator explicitly put under a watcher. `LEADWRIGHT_ASSISTANT=<id>` is set **only in the `claude`
process env, not in the shell**. Neither the operator secret nor the daemon token is ever in a PTY env.

Guard for assistant tasks (LW 4C): the same PreToolUse hook via `--settings` in the launch. Write/Edit/MultiEdit/
NotebookEdit is refused on:
1. everything under `leadsRoot` (so `leadwright.json`, learnings, `audit.jsonl`, beat registers, `principal.md`),
   except the assistant's own working folder `<leadsRoot>/<id>/work/`;
2. the daemon config actually loaded (also when it lives outside via `--config`);
3. the existing `protectedFromWriteRoots`, the LW checkout, the WU checkout, the `sdk-sessions.json` directory,
   `~/.claude` settings and plugins, and `.claude/` inside the working folder (hot-reloaded `disableAllHooks` would
   switch the guard off);
4. **the skill folders of all assistants** (under the configured `skillRoots`), not just its own. Skill changes run
   only through the skill-check task, which the guard exempts by a task kind the launch sets.
Read is refused on the secrets directory (section 5c). Bash is not checked (known gap). Mitigation: Leadwright state
only through the CLI with checks and the operator secret for every operator-only action; `control.py check` reports
changed skills (hint, not block).

## 4. Requirements

Carried over (earlier rounds): AS-1 tasks as normal sessions; AS-2 tick; AS-3 "whose session"; AS-4 closing step with
evidence quote; AS-5 creating tasks only in acts; AS-6 observer via 4a; AS-7 triage merge + fix now (**stopped, unit
13**); AS-11 edit learning lines; AS-16 fold learnings.

| ID | Requirement | Acceptance |
|---|---|---|
| AS-12 | **Model.** Assistant record: `skill`, `reports_to` (`manages` derived), `stage` (default watches), `wake` (exactly one of `schedule`/`event`), `output: {name, check?}`, `approver` (`"you"` or the id in `reports_to`; never its own id), `readRoots`, `writeRoots`, `budget`, `status`. Dropped: `charter_path`, `projects`, `allowed_skills`, `escalation_target`, `paused`. Cross-record rules: no `reports_to` cycle; an approver, `reports_to` target or wake source must exist and not be archived. Packet and drift hash carry the SKILL.md. | Given `approver` is the assistant's own id, or an assistant that is not its superior, validation rejects the record and names it. Given a `reports_to` cycle or a wake on an archived assistant, validation rejects it and names both ends. |
| AS-13 | **Wizard** (mockup 9). (1) what should it do; (2) pick a skill or a new one; (3) skill check: the deterministic steps (`check_skills`, `skill_score`, the existing `skill_intent`, the control check) run **synchronously** through the CLI adapter; only the LLM intent/upgrade step runs as a task; the result shows purpose (max 80 words), CAP-n (1-5), SCN-n (1-5), NG-n (up to 5, the operator ticks which stay) (SC `scripts/skill_intent.py:1-20,185`) plus what it changed; (4) wake (schedule or event from the picker in 1.5), output, stage (default watches), approver (greyed in watches, default you); (5) name, place, roots, budget. Result: assistant + skill commit in the skills repo. | Given the operator picks proposes and wake "Content plan approved — Content planner", the assistant is in proposes with `wake.event = {type: output_approved, from: content-planner}` and `approver = "you"`. |
| AS-14 | **Edit on the assistant page**: every wizard setting has an Edit opening the same wizard step as a dialog. A skill change always goes through the skill check. Writes go through the CLI with If-Match. | Given the operator changes the wake in the dialog and a second writer was faster, the operator gets 412 and the new state. |
| AS-15 | **Output and approval.** Output status `draft → proposed → approved \| rejected`, with `approvedBy`, time, reason. The creator sets at most `proposed`; only the approver sets `approved`; the operator acts only with the operator secret. An assistant approves from a task (CLI) or from a beat (a beat-output effect the daemon applies, identity = the beat's lead, 5b). If the approver is an assistant: it is woken, its Approve becomes an item for the operator; only the operator's confirm sets `approved` (unless "trust its approvals" is on). Approval appends an `output_approved` journal event; the subscribers are woken from it exactly once. | Given the writer sets its own draft to `approved`, the CLI refuses and the audit names it. Given the planner approves and the operator confirms, the next tick wakes the publisher exactly once, also across a daemon restart between approval and tick. |
| AS-17 | **Messages between assistants.** From a task: `leadwright message send --to <assistant> --text … [--about <output-id>]` / `message reply`; from a beat: a `send_message` / `reply_message` beat-output effect the daemon applies through the same lib functions (identity = the beat's lead). Stored in `leadwright.json`; the recipient is woken (internal wake reason); a beat gets its unread messages in the packet (marked read after the beat), a task reads them with `"$LEADWRIGHT_CLI" message list --unread`. A sender in proposes: the message first sits as an item for the operator. Brake: at most 3 rounds per pair and topic, then an item. Never typed into a running session. Shown on both assistant pages under "Doing now". | Given the planner (acts) asks the PO assistant "can we publish like this?", the PO assistant is woken on the next tick, gets the message (packet in a beat, CLI in a task), its reply is stored for the planner, both are in the audit. Given round 4, it lands in the inbox. |
| AS-18 | **Status.** `active` / `inactive` (no beat, no wake, grey) / `archived` (not in the org chart, list "n archived assistants", history, outputs and audit stay; "Restore" sets inactive with the old stage; operator only). Subscribers of an inactive assistant show "wakes on an inactive assistant". | Given the operator archives an assistant, it is missing from the org chart, its audit is readable, and Restore brings it back grey. |
| AS-19 | **Approve, Decline, Discuss.** Every item has the same three actions, always visible (like reminders today: `.inbox-row.is-rem .triage-row-actions{visibility:visible}` in the compiled `app.css`), also on a phone. Approve and Decline (with reason) go through the CLI (`leadwright item approve|decline`) with the operator secret; the assistant is woken and acts. Discuss opens the session the item came from (terminal). Inbox and page never write into a session; `inbox-no-writepath` stays. One shared component `AssistantItemActions`, light and dark tone. Ordinary session questions keep "Answer in the terminal" (WU `client/src/pages/inbox/InboxResumeButton.tsx:1-15`). | Given a content plan waits, inbox and planner page show the same three buttons; Approve sets `approved` and wakes the planner without anything typed into its session; Discuss opens exactly its session. Given an ordinary session question, only "Answer in the terminal" shows. |
| AS-8 | **Org page** (mockup 6): chart on `--g100`; the operator as a node at the top; node: name, stage, state, one line; inactive grey dashed; link to the archived ones. | Given an inactive assistant, it is grey dashed in the tree. |
| AS-9 | **Assistant page** (mockup 7): header = skill; the skill name is the link and opens the SKILL.md read-only in the existing viewer (WU `client/src/components/org/OrgDocViewerModal.tsx:1-8`) through `leadwright skill show`; one Edit opens the wizard's skill step; control hint with Fix; "Waiting for you" uses AS-19; settings with an Edit per row; Doing now; What it learned (+ Fold); What it finished: the last 5 + "More…" opens a dialog with all. | Given 12 outputs, the page shows 5 and the dialog 12. |

### 4a. Write path into a session (watcher only) and loop brakes

Route `POST /api/external/tasks/:id/answer` (WU 11), called only by the daemon with the daemon token (section 5c),
**only for a watcher** answering a watched session (messages never use it, 2b.5). The task → watcher mapping is
`watchedBy` in `leadwright.json`, set only through `leadwright watch set|clear` with the operator secret (the WU
control calls that CLI). `turnRef` (id of the last transcript entry or the question's `tool_use_id`) is compared
against the current JSONL → 409 if anything moved; `lastInputAt` per PTY: input from the operator within the last
30 s → 409 "operator is typing"; **both are rechecked under a per-task lock immediately before `pty.write`**. Menus
(AskUserQuestion) answered by option number only when the answer equals an option, otherwise 409 (stay in propose);
origin prefix "(from <assistant>) "; text sanitised (strip ESC, `\x03`, interior `\r`), bracketed paste,
length-capped, exactly one trailing `\r`; every 409 carries a reason; every send is audited on both sides (WU route
audit and LW `answer_sent` audit entry, both with `turnRef`, time and `writtenHash` = sha256 over the bytes actually
written after prefix and sanitising, without the bracketed-paste markers and the trailing `\r`; the route returns it)
and shown as one line in the target task's Mission activity. LW 5 uses `writtenHash` (fallback: `turnRef` + time) to
reject injected turns as evidence.

Brakes (counters live in the `runtime` section of `leadwright.json`, section 5a, never in the beat): one answer per
`turnRef`; 3 answers per target session per hour; 3 rounds per assistant pair and topic (messages and approval
rounds); 20 wakes per assistant per day. The WU route enforces the first two independently from its own audit (a
daemon bug cannot exceed them). "Wakes" = every wake that would start a beat or task: schedule, event and internal
(message, approval requested); the counter resets at local midnight of the daemon host. On the 21st wake the wake is
**skipped, not deferred**: a schedule wake waits for its next slot, an event wake gets its consumed marker with reason
`brake`, and an item tells the operator. On any brake the audit records `loop_brake_hit`; a watcher falls back to
propose for that session.

### 4b. Degraded paths

- Launch route down or refusing: the daemon **never leaves a claim behind without an acknowledged launch** — it either
  claims and releases on failure, or launches before committing the claim; either way the audit names the reason and
  the next tick retries. Never a silent headless fallback.
- WU restart kills its PTYs: a recovered assistant task is **not relaunched automatically**; it is released to the
  board with an audit entry and an item ("task interrupted, start it again?"). A vanished PTY marks the session
  `interrupted` on the board.
- The 12 h idle reaper is rechecked for assistant tasks (longer grace, item before reaping).
- Every WU call into the CLI shows a pending state in the UI (the spike measures CLI cold start on Windows).

## 5. Data: Leadwright owns its state

### 5a. New: `<leadsRoot>/leadwright.json`

```
{ "schemaVersion": 1,
  "assistants": { "<id>": { "rev": 7, "name", "skill", "reports_to", "stage", "wake", "output", "approver",
                            "readRoots", "writeRoots", "budget", "status", "statusBeforeArchive", "trustApprovals": { "<id>": true },
                            "learnings_path", "max_concurrent_tasks", "allowed_tools", "model",
                            "actionId", "watchPaths", "pluginDirs", "beatTimeoutMs" } },
  "outputs":    { "<output-id>": { "rev", "assistant", "name", "ref", "status": "draft|proposed|approved|rejected",
                                   "approvedBy", "proposedBy", "at", "reason", "taskId" } },
  "messages":   { "<msg-id>": { "rev", "from", "to", "about", "text", "at", "round",
                                "state": "proposed|sent|read|answered|refused" } },
  "items":      { "<item-id>": { "rev", "kind": "output_approval|assistant_approval|watcher_answer|message|brake|interrupted|learning_fold",
                                 "assistant", "ref", "sessionTaskId", "at", "state": "open|approved|declined|gone", "reason", "decidedBy" } },
  "watchedBy":  { "<taskId>": { "assistant", "setBy": "operator", "at" } },
  "runtime":    { "wakesPerDay": { "<id>": { "day", "count" } }, "consumedEvents": { "<eventId>": { "at", "result" } },
                  "answersPerTurnRef": { "<turnRef>": { "at" } }, "answersPerSession": { "<taskId>": [ "<at>" ] },
                  "roundsPerPairTopic": { "<a>|<b>|<topic>": { "count" } } } }
```

- `assistants`, `outputs`, `messages`, `items` carry a per-record `rev` for If-Match. **`runtime` and `watchedBy` sit
  outside every per-record `rev`**, so daemon counter writes never cause a 412 in the UI.
- One file lock (`lib/file-locks.ts`), re-read under the lock, tmp+rename (`lib/atomic-write.ts`). `schemaVersion`
  with a loader that refuses an unknown newer version by name. **No migration from `org-chart.json`** (2b.2).
- `items` is the single "waiting for the operator" list: proposed outputs, an assistant's approval waiting for the
  operator's confirm, watcher proposals, proposed messages, brake hits, interrupted tasks, fold reminders. The WU inbox
  aggregator reads it; `lead_question` stays for legacy lead questions only.
- Text stays text: `principal.md`, org documents, learnings, `audit.jsonl` stay files.
- The daemon config keeps only daemon/host settings (intervals, paths, sync roots, `skillRoots`, secrets directory).
  `skillRoots` (the folders a `skill` may resolve into, including the skills repo path) is a new daemon-config key
  owned by LW D1; every skill resolution fails closed when it is empty.

### 5b. Who writes: only Leadwright

- The Leadwright CLI is the only writer. It validates (schema, AS-12/15/17 rules), locks, writes atomically, writes
  the audit. Its JSON output is a **versioned contract** (`contractVersion` in every reply, documented exit codes,
  conflict = a dedicated exit code mapped to 412), pinned by a contract test in each repo.
- The WebUI reads `leadwright.json` directly (validated by a vendored schema, mtime cache) and writes only through the
  CLI (same transport as `leadwright-preflight-transport.ts`, extended to respect exit codes). Edit dialogs send
  `--if-match <rev>`.
- Skills set output status only via `leadwright output propose`; a publishing skill asks `leadwright output status
  <id>` before publishing and publishes only `approved`.
- **Beats cannot call the CLI** (`--restricted`, no Bash, LW `lib/lead-spawn-tool-allowlist.ts`). A beat acts through
  **beat-output effects** (`propose_output`, `approve_output`, `send_message`, `reply_message`, next to the existing
  card/claim effects) that the daemon applies **through the same lib functions the CLI uses** (same validation, same
  audit), with identity = the beat's lead; the beat's stage gates which effects apply (LW 3). Unread messages reach a
  beat through the packet (LW 7). **Tasks** use `"$LEADWRIGHT_CLI"`.
- Identity of a task caller: the CLI derives it from `LEADWRIGHT_TASK_ID` → that task's `claimedBy` in
  `sdk-sessions.json`, and **refuses** when `LEADWRIGHT_ASSISTANT` is set and disagrees (LW D2). The CLI refuses
  `approve` when the caller created the output. Operator-only actions require the operator secret (section 5c);
  without it the CLI denies. Remaining spoof (a session's Bash can set another task's id): documented in LW T's ADR.

### 5c. Operator secret and daemon token (owned by LW T)

- LW unit T owns both: a secrets directory configured in the daemon config (default outside leadsRoot, e.g.
  `~/.leadwright-secrets/`), never inside leadsRoot or any read root (pre-flight finding otherwise), owner-only
  permissions (POSIX `0600`/`0700`; Windows ACL restricted to the current user), `leadwright secrets init|rotate`,
  timing-safe comparison, rotation invalidates the old value immediately.
- **Operator secret**: read only by the WebUI server process; passed to the CLI on stdin (never argv, never env of a
  PTY); the CLI's operator-only commands verify it and deny by default.
- **Daemon token**: read by the daemon; sent in a header to the WU start route (4A1) and answer route (11); the WU
  server verifies it against the same file.
- Both are blocked for Read in the beat and task read guards.
- **What "hard" means, stated honestly (T's ADR):** the boundary is hard against the assistant's file tools
  (Read/Write/Edit, through the guards) and against the CLI (default deny without the secret). Two bypasses remain for
  a process running as the same OS user: (1) reading the secret or token file through Bash; (2) calling the WU routes
  directly (e.g. `curl` to localhost). Cheap mitigation in this campaign: every WU route that acts with the operator
  secret requires `Sec-Fetch-Site: same-origin` **and** a trusted `Origin` and refuses when either is absent or not
  trusted; "trusted" is **the existing policy** of WU `server/src/lib/resolveTrustedOrigins.ts` (explicit
  `WEBUI_TRUSTED_ORIGINS`; the `tailscale` profile allows `*.ts.net` and the Tailscale IP; loopback by default), never
  a new list, so approving from the phone through the Tailscale MagicDNS origin keeps working. Every such call audits
  the `User-Agent` (WU B2 ships the guard, WU 6 tests it). Both headers can be forged by a deliberate same-user caller
  (curl can send them); the guard stops naive and scripted calls, not a determined same-user process. The
  real fix (a separate OS user for the WU server, or a peer-process check) is a **later item**, not in this campaign.
  The remaining caller-identity spoof (5b) is recorded in the same ADR.

### 5d. Per-lead legacy keys (no mapping)

LW 0A1 and 0A2 remove each per-lead key from the daemon-config schema and record its fate in an ADR: `shadowLeads` /
`draftLeads` → the record's `stage`; `leadReadRoots` / `leadSyncReadRoots` / `leadReadableProjects` → `readRoots`;
`leadWriteRoots` → `writeRoots`; `leadProjectRoots` → dropped (cwd = working folder); `leadEventBeatMinGapMs` →
dropped (one global 1 min gap, LW 2); `leadActionIds` → decided in **LW 0A1** (record field `actionId`, or an action
derived from the assistant; recorded in its ADR; touches `lib/host-requirements.ts`, `lib/lead-card-create.ts`);
`leadWatchPaths` → record field `watchPaths`, **kept** as the `file_changed` wake event of 1.5 (LW 0A2 moves its
readers, LW 2 makes it a wake event); `leadPluginDirs` → record field `pluginDirs` (`daemon/config.ts:211`
`resolvePluginDirsForLead`); `leadBeatTimeoutMs` → record field `beatTimeoutMs`. LW 0A1/0A2 may extend D1's schema
for these fields and then regenerate `schemas/leadwright-state.schema.json`. A legacy key present in a config is ignored and
reported as a **warning** finding ("<key>: moved to leadwright.json") for the whole campaign, so the WU side keeps
working until WU B2 has merged; turning the warning into an error is a follow-up after the campaign, not part of it.

## 6. Skill check: what Leadwright uses

The skill-check repo (`shipwright-skill-check`, SC) stays independent and is **not changed** by this campaign.
- Reuse (CLI with JSON, through a LW adapter): scan + authoring limits (`check_skills.py`), instruction list + classes
  (`derive_requirements.py`, `classify_acs.py`), scoring (`skill_score.py`), **intent** (`skill_intent.py`: purpose,
  non-goals, capabilities, scenarios, ids NG-/CAP-/SCN-n, fingerprint, `write`/`confirm`/`diff`/`assign`; SC commit
  c3eaeff of 2026-11-28), `trace_check.py`, `enforce.py`, `control.py on|check` (SC `scripts/control.py:2-20,88-96`).
- Deterministic steps run synchronously through the adapter (`leadwright skill check`); only the LLM intent/upgrade
  step runs as a skill-check task.
- Do not take over: the server and view (port 3921), chat steering, transcript evaluation, fixed paths.
- Leadwright's own part: declared output with a check script; fixed choices become arguments; an input reference to
  another assistant's output.
- Control: hint + Fix only (decision 7). `control.py check` runs before every acts task only to keep the hint current;
  exit 1 changes nothing about the start.

## 7. Out of scope

Built-in chat; publishing without a task; budget gate for sessions; a new triage UI; changes to SC; several wakes;
projects for assistants; approval chains over more than one level; PO assistant and determinism watcher; any data
migration; injecting messages into a running session.

**Skills are out of scope for this campaign (operator, 2026-11-29).** No skill is created or adapted here; no
assistant is set up. The operator will create assistants and their skills later himself through the new wizard. When
existing skills are adapted later, they **must keep working without Leadwright**, and the old version goes to the
skills archive first.

## 8. Not verified yet (the spike, WU unit S, answers these first)

1. An interactive `claude` command template started in a server-side PTY without a browser; then attach with a
   **WebSocket client** (not a browser) and confirm one process, no second `--resume`.
2. AskUserQuestion menu keys in the PTY; TUI behaviour under `--permission-mode dontAsk`.
3. The skill as the first prompt line in an interactive session (the beat path proved a `/`-first prompt is
   dispatched as a slash command in `-p` mode — LW `lib/lead-spawn-exec.ts` `buildBeatPrompt`).
4. The PreToolUse guard via `--settings` without `--restricted`; **does it fire for Write/Edit inside a Task
   subagent**; **can the session switch it off through `.claude/settings.local.json`** in its working folder.
5. Whether `LEADWRIGHT_NO_SESSION_HOOK` set on the PTY spawn reaches the `claude` process; whether a variable can be
   set for the `claude` process only, not the shell.
6. `control.py check` duration; **LW CLI cold start on Windows** (drives the UI pending states); whether WU's CLI
   calls run on Windows without a shell window.

**If the spike disproves an assumption, the orchestrator adapts the dependent units (smallest honest change) before
they start, and writes the change into both the live campaign dir (`sub-iterates/<id>-<slug>.md`, while the unit is
`pending`) and the tracked `…-UNITS.md` copy, and records it in this brief.**

### 8a. Spike verdicts (WU S, shipwright-webui PR #642, 2026-11-29)

Full record: shipwright-webui `.shipwright/planning/campaigns/assistant-sessions/spike-findings.md` (Claude Code CLI
2.1.332, Windows). Confirmed: one process across server-side start and WebSocket attach (8.1); a skill as the first
prompt line is expanded (8.3; plugin skills as `/<plugin>:<skill>`, an unknown skill gives no turn); the PreToolUse
guard via `--settings` fires at top level and inside a Task subagent (8.4); env on the PTY spawn reaches `claude`, and
a `claude`-only variable works per shell kind (8.5); LW CLI cold start about 1.1 s first call, 0.25-0.33 s warm (8.6).

Disproved or partial, and what changes (the affected unit briefs carry a "Spike verdicts" block; the block wins over
older text in that unit):

- **`--permission-mode dontAsk` is disproved for assistant tasks**: it refuses AskUserQuestion, Write and Edit even
  with allow rules. Section 3b's launch becomes `--permission-mode default` plus `--allowedTools` (Bash, Read, Write,
  Edit, Glob, Grep, Skill, Task, Agent, WebFetch, WebSearch), with `--strict-mcp-config` (claude.ai MCP connectors
  bypass `--tools`) and `--setting-sources user`. Cost: the CLI's own permission prompts come back for anything no
  rule covers. WebFetch does not exist in this CLI. Units: LW 4C, WU 4A1.
- **The guard can be switched off** through `.claude/settings.local.json` (`disableAllHooks`). Narrowed, not closed:
  `"disableAllHooks": false` in the generated settings, `--setting-sources user`, guard files outside writable paths,
  a gated live test; the remaining Bash paths go into LW 4C's ADR. Unit: LW 4C.
- **Menu keys**: an AskUserQuestion option is chosen by exactly one raw digit; a digit plus Enter, a bracketed-paste
  digit and free text into an open menu all select the wrong thing. The answer route writes into a menu only when it
  is positively an AskUserQuestion menu and refuses permission prompts, the trust dialog, multiSelect and
  multi-question menus (section 4a narrows accordingly). Units: WU 11, LW 12.
- **Start ownership and trust**: three WebUI sites create a PTY without env for a task; the start route owns the PTY
  of an assistant task and those sites refuse it; an untrusted working folder opens the trust dialog, so the start
  refuses it. Units: WU 4A1, WU 4A2 (new liveness states "waiting for you", "did not start").
- **Shell window**: CLI calls from the console-less production server open a visible cmd window; the CLI client sets
  `windowsHide: true`. Unit: WU B2.
- **`control.py check` duration** could not be timed (no skill under control). Unit: LW 8.

Stage 3 on the spike added: dontAsk itself works with allow rules (LW beats already pass `--allowed-tools`, `lib/lead-spawn.ts:253`; only AskUserQuestion forces default mode); the operator's user-level permission rules stay part of the perimeter under `--setting-sources user`; the `cmd /c` form for a `claude`-only variable must not carry free task text through a shell parser (WU 4A1); a menu answer is confirmed in the transcript after it is written (WU 11).

No change for LW 4B, LW 5 and WU 4A3.

## 9. Units

Each unit is one `/shipwright-iterate`, built by a sub-iterate-runner, done only when merged with green checks.
Complexity is a floor. `depends_on` only knows ids of its own campaign; cross-repo waits are enforced by the
orchestrator (section 10). Every unit brief in `…-UNITS.md` is self-contained (scope, files, depends_on, cross-repo
waits, complexity floor, testable ACs).

**File-overlap decision.** LW 2, 3, 8 and 4C touch overlapping files (`daemon/config.ts`, `daemon/tick.ts`,
`daemon/scheduler.ts`, `lib/context-packet.ts`). 3 is serialized after 2 (both rewrite the tick path). 8 (new adapter
module plus one config key) and 4C (hook modules) may run in parallel with 2/3; the **rebase risk is accepted
explicitly** — the serial branch strategy bases every unit on fresh `origin/main`, so a conflict is resolved by the
later unit's runner.

### 9a. Leadwright (`leadwright`, campaign `assistant-sessions`)

| ID | Title | Covers | Floor | depends_on | Cross-repo wait |
|---|---|---|---|---|---|
| T | Operator secret and daemon token: location, permissions, rotation, verification | 2b.3, 5c | medium | - | - |
| D1 | `leadwright.json` store and schema (items, watchedBy, runtime, cross-record rules, `skillRoots`) | 5a, AS-12, AS-18 | medium | - | - |
| D2 | CLI core: `state`, `watch`, `skill show`, operator identity, versioned contract | 5b, AS-14, AS-18 | medium | D1, T | - |
| D3 | CLI: `output propose\|status\|list`, `message send\|reply\|list`, `inbox list` | 5b, AS-15/17 store | medium | D2 | - |
| 0A1 | Daemon reads assistants from `leadwright.json`; status gates beats; stage → access; working folder | AS-12, AS-18, 3a, 1a | medium | D2 | - |
| 0A2 | Guards, hook configs and pre-flight read `leadwright.json`; legacy-key findings | 1a, 5d | medium | 0A1 | - |
| 0B | Skill instead of charter (packet, drift hash, FR-04.13 superseded) | AS-12 | medium | 0A1 | - |
| 2 | Tick 60 s, wake, wake-reason list, `output_approved` consumption, brakes | AS-2, 4a | medium | 0B, 0A2 | - |
| 3 | Acts-only task creation, 5 tasks per beat, proposes semantics; beat-output effect envelope | 3a, AS-5, 5b | medium | 2, D3 | - |
| 8 | Skill-check adapter: synchronous checks, intent, control status | 6 | medium | 0B | - |
| 4C | Write/read guard for assistant tasks; `task-launch-spec` | 3b | medium | 0A2, T | WU S |
| 4B | Launch path through the WebUI PTY route; liveness; degraded paths | AS-1, 4b | medium | 4C | WU 4A3 |
| 5 | Closing step: record, evidence turn pointer, `output propose` | AS-4 | medium | 2, 4B, D3 | - |
| 6 | Output approval, `item approve\|decline`, trust, `output_approved` journal event | AS-15, AS-19 | medium | D3, 3 | - |
| 9 | CLI for wizard and edit (create, update, wake options, skill-check task) | AS-13, AS-14 | medium | 8, D3 | - |
| 10 | Learnings CLI: edit lines with If-Match, fold | AS-11, AS-16 | medium | D2 | - |
| 12 | Watcher: answers a watched session through the WU route; watcher items; brakes | AS-6, 4a | medium | 6 | WU 11 |
| 7 | Messages between assistants (store + wake, read via CLI) | AS-17 | medium | 6 | - |

Deviations from the spec's dependency table, each the smallest honest change: D split into D1/D2/D3 and 0 into
0A1/0A2/0B (each part is already medium; one unit would be large, which a campaign runner refuses). New unit T owns
the credentials (2b.3). LW 6 no longer waits for 5 and LW 10 no longer for 9 (review). LW 9 no longer waits for 4B:
creating the skill-check task on the board does not need the launch path; launching it does, and that is 4B's job at
run time. LW 7 no longer waits for WU 11 or LW 12 (store + wake only, 2b.5). `task-launch-spec` lives in LW 4C so
that WU 4A1 can derive the launch from Leadwright before LW 4B builds on WU 4A1-4A3. LW 3 also waits for D3, because
the beat-output `propose_output` effect applies D3's lib functions.

### 9b. WebUI (`shipwright-webui`, campaign `assistant-sessions`)

| ID | Title | Covers | Floor | depends_on | Cross-repo wait |
|---|---|---|---|---|---|
| 1 | Board: "whose session", purple pill | AS-3 | small | - | - |
| S | Spike: server PTY, WebSocket attach, menu keys, guard (incl. Task subagent, settings.local), env, CLI cold start | AS-1, 3b, 8 | small | - | - |
| B1 | Bridge, read side: every org reader reads `leadwright.json` (vendored schema, mtime cache) | 1a, 5b | medium | - | LW 0A2 |
| B2 | Bridge, write side: freeze legacy org writes; CLI transport with exit codes and contract pin; countersign/reject/audit/release writes decided | 1a, 5b, 2b.2 | medium | B1 | LW D3, LW 0A2 |
| 4A1 | Start route: auth, `task-launch-spec` derivation, refusals, PTY spawn with env and tool list | AS-1, 3b | medium | S, B2 | LW 4C, LW T |
| 4A2 | Launch once across browser attach; liveness, interrupted, reaper grace | AS-1, 4b | medium | 4A1 | - |
| 4A3 | Start contract file; WebUI live-test gate and manifest; gated live start | AS-1 | small | 4A2 | - |
| 11 | Route `POST /api/external/tasks/:id/answer` (watcher only), `lastInputAt`, brakes | 4a | medium | 4A2, B1 | LW D2, LW T |
| 14A | Org page incl. inactive and archived; restore confirmation | AS-8, AS-18 | medium | B2 | - |
| 14B | Assistant page (read), control hint, More dialog, skill link | AS-9 | medium | B1 | LW 0B, LW 8 |
| 6 | Approval route through the CLI with the operator secret; inbox items aggregator; trust switch | AS-15, AS-19 | medium | 14B, B2 | LW 6 |
| 14D | `AssistantItemActions` (Approve/Decline/Discuss) in inbox and page | AS-19 | medium | 6 | - |
| 9A | New wizard (mockup 9) through the CLI | AS-13 | medium | B2 | LW 9 |
| 9B | Edit dialogs on the assistant page, If-Match / 412; control Fix | AS-14, AS-9 | medium | 9A, 14B | - |
| 10 | Fold learnings: button and inbox reminder | AS-16 | small | 14B, B2 | LW 10 |
| 14C | Edit learning lines through the CLI; retire the generic file PUT | AS-11, 5b | medium | 10, 9B | - |
| 12 | Watcher items in the inbox with AS-19 actions; watch control | AS-6 | medium | 14D, 11 | LW 12 |
| 7 | Messages on the assistant pages and as inbox items | AS-17 | small | 14D | LW 7 |

### 9c. Stop list (not built in this campaign)

- **13** (shipwright + WebUI, `--by` for triage amend/dismiss, AS-7): the operator must fix something in shipwright
  first and give the go.
- **15** (live run with real assistants through the wizard): done together with the operator later.
- Former skill units **K1-K5**: removed from scope (section 7). Former `state migrate`: removed (2b.2).

WU 4A is pre-split into 4A1/4A2/4A3 (validation pass): the route was too large for one medium unit. WU 4A1 waits for
WU B2 because B2 ships the exit-code-aware CLI client and the operator-route header guard that 4A1 uses (4A1 does not
ship its own client). WU 11 waits for WU B1 (it reads `watchedBy` through B1's reader). Between WU B2 (legacy
creation frozen) and WU 9A (new wizard) no assistant can be created in the UI; harmless, since there are no live leads
(2b.2).

Hard rules for every unit: never start the Leadwright daemon or any real lead/assistant; never install the
`session_waiting` hook; live CLI tests are allowed only behind their repo's gate (LW `LEADWRIGHT_LIVE_CLAUDE_TESTS=1`,
new files added to `scripts/live-test-manifest.ts`; WU the gate WU 4A3 defines, with its manifest) and are excluded
from CI; the spike is allowed. Everything written into a repo is English. Commits carry no `Claude-Session:` trailer.

## 10. Cross-repo ordering — explicit override of campaign-mode step 3a / step 4

`depends_on` cannot name a unit of the other repo. The other repo's units are not in this campaign's
`loop_state.json`, so `next-batch` treats a unit with an unmet cross-repo wait as ready. Holding such a unit with
`held` is dangerous on its own: `held` is TERMINAL (`loop_state.py` `TERMINAL = {merged, failed, held}`), so a
`next-batch` exit 2/4 would lead campaign-mode 3a straight to sweep and Finalize (`finalized: true`, after which
every later `next-batch` exits 1) while the other repo is still building. **For this campaign the following protocol
overrides campaign-mode.md step 3a and step 4.** One campaign loop per campaign worktree (each repo runs its own
loop); the two loops may share one session id. A loop that waits in the background waits with a Monitor until-loop
of at most 30 minutes per round and then runs `check_campaign_session_lock.py touch` before the next round.

### 10a. Machine-readable wait table

The loop orchestrators parse this block (fenced, info string `json cross-repo-waits`). `unit` waits until every entry
in `needs` is satisfied.

```json cross-repo-waits
{
  "version": 1,
  "campaign": "assistant-sessions",
  "repos": {
    "leadwright":       { "path": "C:/01_Development/leadwright",       "campaignWorktree": "C:/01_Development/leadwright/.worktrees/campaign-assistant-sessions" },
    "shipwright-webui": { "path": "C:/01_Development/shipwright-webui", "campaignWorktree": "C:/01_Development/shipwright-webui/.worktrees/campaign-assistant-sessions" }
  },
  "waits": [
    { "repo": "leadwright",       "unit": "4C",  "needs": [ { "repo": "shipwright-webui", "unit": "S" } ] },
    { "repo": "leadwright",       "unit": "4B",  "needs": [ { "repo": "shipwright-webui", "unit": "4A3" } ] },
    { "repo": "leadwright",       "unit": "12",  "needs": [ { "repo": "shipwright-webui", "unit": "11" } ] },
    { "repo": "shipwright-webui", "unit": "B1",  "needs": [ { "repo": "leadwright", "unit": "0A2" } ] },
    { "repo": "shipwright-webui", "unit": "B2",  "needs": [ { "repo": "leadwright", "unit": "D3" }, { "repo": "leadwright", "unit": "0A2" } ] },
    { "repo": "shipwright-webui", "unit": "4A1", "needs": [ { "repo": "leadwright", "unit": "4C" }, { "repo": "leadwright", "unit": "T" } ] },
    { "repo": "shipwright-webui", "unit": "11",  "needs": [ { "repo": "leadwright", "unit": "D2" }, { "repo": "leadwright", "unit": "T" } ] },
    { "repo": "shipwright-webui", "unit": "14B", "needs": [ { "repo": "leadwright", "unit": "0B" }, { "repo": "leadwright", "unit": "8" } ] },
    { "repo": "shipwright-webui", "unit": "6",   "needs": [ { "repo": "leadwright", "unit": "6" } ] },
    { "repo": "shipwright-webui", "unit": "9A",  "needs": [ { "repo": "leadwright", "unit": "9" } ] },
    { "repo": "shipwright-webui", "unit": "10",  "needs": [ { "repo": "leadwright", "unit": "10" } ] },
    { "repo": "shipwright-webui", "unit": "12",  "needs": [ { "repo": "leadwright", "unit": "12" } ] },
    { "repo": "shipwright-webui", "unit": "7",   "needs": [ { "repo": "leadwright", "unit": "7" } ] }
  ]
}
```

Human view of the same table: LW 4C ← WU S; LW 4B ← WU 4A3; LW 12 ← WU 11; WU B1 ← LW 0A2; WU B2 ← LW D3 + LW 0A2;
WU 4A1 ← LW 4C + LW T; WU 11 ← LW D2 + LW T; WU 14B ← LW 0B + LW 8; WU 6 ← LW 6; WU 9A ← LW 9; WU 10 ← LW 10;
WU 12 ← LW 12; WU 7 ← LW 7. The graph over both repos is acyclic (checked: no unit transitively waits on itself).

### 10b. When is a need satisfied

A need `{repo, unit}` is satisfied iff, read-only and freshly: the other repo's `loop_state.json` in its campaign
worktree (`<campaignWorktree>/.shipwright/loop_state.json`) has that unit at status `merged` with a non-empty
`merged_commit`, **and** `git -C <path> fetch origin main` followed by `git -C <path> merge-base --is-ancestor
<merged_commit> origin/main` exits 0. Anything else (file missing or unparsable, unit not merged, ancestry check
fails) = not satisfied (fail closed).

A need is **failed** (waiting will not satisfy it) when the needed unit is `failed`, **or** `held` with any
`reason_code` other than `cross_repo_wait`, **or** the other repo's `loop_state.json` has `finalized: true` while the
unit is not `merged`. Then the waiting unit is marked `held` with `reason_code: cross_repo_prereq_failed` (reason
naming the repo, the unit and the observed state) and reported to the operator; from then on it is no longer an open
wait. The operator resumes it later with `held -> pending` once the prerequisite is fixed.

An **open wait** = a unit of this campaign that is `pending` (or `held` with `reason_code: cross_repo_wait`) and has at
least one unsatisfied need.

### 10c. Loop protocol (replaces step 3a's direct `next-batch` call)

At the start of every wave, after the session-lock `touch` of step 3a:

1. Run the read-only twin first: `uv run "{shared_root}/scripts/lib/loop_claim.py" readiness --state
   .shipwright/loop_state.json --campaign-worktree "{project_root}"`. R = its `ready_ids`.
2. W = the units in R that are open waits (10b).
3. **If R \ W is empty** → WAIT, do not call `next-batch`:
   - if there is no open wait at all, continue with the normal step 3a call (its exit 2/4 handling then applies as
     written);
   - otherwise poll: every 5 minutes re-evaluate 10b for all open waits (in the background: a Monitor until-loop of
     at most 30 minutes per round); run `check_campaign_session_lock.py touch` at least every 30 minutes (well inside
     the 7200 s lease; a non-zero touch is LOCK-LOST as in 3a); as soon as one
     need is satisfied, start the next wave at step 1. If both repos' loops are in WAIT with every open wait pointing
     at the other repo's open waits, that is a plan bug: report it to the operator and keep waiting.
4. **Else** hold W only around the claim call: for each unit in W run `loop_claim.py mark --state
   .shipwright/loop_state.json --unit <id> --status held --reason "cross-repo wait: <repo> <unit>" --reason-code
   cross_repo_wait --operator campaign-orchestrator`; call `next-batch` exactly as step 3a says; **immediately after
   it returns, whatever its exit code**, flip every unit of W back with `loop_claim.py mark … --unit <id> --status
   pending --reason "cross-repo wait re-armed" --reason-code cross_repo_wait --operator campaign-orchestrator`, then
   act on the exit code. The flip-back must also run if the orchestrator is about to STRICT-STOP.
5. **`next-batch` exit 2 or exit 4 while any open wait exists = WAIT (step 3), never sweep, never Finalize.**
6. Step 4 (Finalize) runs only when no open wait exists and `next-batch` exits 2 with an empty
   `blocked_pending_ids` (or exits 4 with every remaining pending unit transitively blocked inside this repo, after
   the normal sweep).
7. A resumed loop (fresh session) first flips every `held` unit with `reason_code: cross_repo_wait` back to
   `pending`, then starts at step 1.

A unit's brief must state the exact other-repo contract it consumes (CLI command and JSON shape, route and payload,
file and schema), read from the other repo's merged `origin/main`, never from this brief alone.

### 10d. Critical path

WU S → LW 4C → WU 4A1 → 4A2 → 4A3 → LW 4B → LW 5 (WU 4A1 also needs WU B2). LW T, D1 → D2 → 0A1 → 0A2 / 0B → 2 → 3 → 6 → 12 / 7 runs in parallel; WU B1 →
B2 start as soon as LW 0A2 and D3 have merged; WU 6 → 14D → WU 12 / 7 close the run.
