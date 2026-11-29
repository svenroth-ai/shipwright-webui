# Campaign brief: assistant sessions (`assistant-sessions`, repos `leadwright` + `shipwright-webui`)

Date: 2026-11-29 · Status: rev 1, campaign definition only, nothing built · Branch strategy: `serial` in both repos.
This file is identical in both repos (`.shipwright/planning/campaigns/2026-11-29-assistant-sessions-BRIEF.md`).
It is the English translation of the operator-approved private spec (leadwright `spec/lead-sessions-spec.md`, round 8,
gitignored) plus the binding operator decisions. Where this brief and a unit file disagree, this brief wins; where
this brief and the code disagree, **the code wins and the unit records the gap** (every `path:line` below was read on
2026-11-28/29 and must be re-read before it is relied on).

Repos: **LW** = leadwright, **WU** = shipwright-webui. Two campaigns, one per repo, both slug `assistant-sessions`.
Approved mockups: WU branch `docs/lead-sessions-mockups`, folder
`.shipwright/planning/campaigns/lead-sessions-mockups/` (PR #639). Pages: `01-inbox`, `02-session`, `03-board`,
`04-campaign`, `05-triage`, `06-org`, `07-assistant`, `08-recorded`, `09-new-assistant`, plus `frames/`.
Until #639 merges, read them with `git show origin/docs/lead-sessions-mockups:<path>`.

## 0. Words

In every UI a lead is called an **assistant**; identifiers in code may keep `lead`. **Skill** = the job (`SKILL.md`
plus scripts). **Output** = the one thing an assistant hands on. **Approver** = who approves an output: the operator
("you") or the assistant directly above it. **Wake** = a schedule or an event. **Tick** = the internal one-minute
check, pure code, never shown in the UI. **Stage** = `watches` / `proposes` / `acts`. **Status** = `active` /
`inactive` / `archived`. **Message** = one assistant writing to another (AS-17). Everything an assistant produced
carries a **purple pill**.

## 1. The model

1. An assistant is **one skill plus settings**. The SKILL.md is the job; the charter is dropped. `principal.md` applies
   to all assistants.
2. Settings: name and place in the org chart (`reports_to` / `manages`), stage, wake (mandatory, exactly one),
   declared output, approver, read roots, write roots, budget, status; plus the learnings list. **No projects**: an
   assistant is not attached to a project; its roots say what it may read and write.
3. Stage is chosen at creation, default `watches`.
4. Approver is a field on every assistant. Greyed out in `watches`. Default "you" in `proposes`. In `acts` an
   assistant may do everything **except approve its own output**. v1: approver = "you" or the direct superior
   (`reports_to`). An assistant's approval reaches the operator first as a proposal; per pair the operator can switch
   on "trust its approvals".
5. Wake: a schedule, or one event from a picker: the declared outputs of all other assistants ("Content plan approved
   — Content planner") plus fixed events (triage entry arrives, campaign stops, watched session stops, task done).
6. Assistants write to each other (AS-17), same protected path as a message into a session; the recipient is woken.
7. Status: `inactive` = no wakes, grey in the org chart; `archived` = gone from the org chart, history kept,
   restorable (AS-18).
8. **All Leadwright data belongs to Leadwright** (section 6): one JSON file with assistants, outputs (status
   `draft|proposed|approved|rejected`, who approved) and messages. The WebUI changes it only through Leadwright; skills
   read and set output status only through a small Leadwright CLI, never through a product-specific field.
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
| Stage lists `shadowLeads`/`draftLeads`, `leadWriteRoots`, `leadReadRoots` in the daemon config | LW `lib/hook-read-protection-config.ts:96-100`, `daemon/config.ts:93-112` | move to the assistant record |
| Org data under `leadsRoot`, default `~/.claude/leads`; `<leadsRoot>/daemon-config.json`; per lead `audit.jsonl`, `beat-register.json` | LW `lib/leads-root.ts:64`, `lib/daemon-config-discovery.ts:8`, `lib/audit-append.ts:4`, `lib/beat-register.ts:2` | plus `<leadsRoot>/leadwright.json` |
| Tick, log line, min interval, re-read | LW `daemon/config.ts:31,114`, `daemon/tick.ts:124-132`, `daemon/scheduler.ts:149,267` | 60 s internal, no log line on `not-due`, 1 min minimum, re-read every tick |
| Lead wizard (builds a default charter) | WU `client/src/components/wizard/LeadSetupWizard/LeadSetupWizard.tsx:20-57`, route `org/new-lead` `client/src/router.tsx:53-55` | new wizard (AS-13) |
| Daemon starts tasks headless (`spawn` detached, `stdio:"ignore"`) | LW `lib/lead-task-launch.ts:115-124` | AS-1 |
| Claim starts: fixed tool list, `dontAsk`, no `--restricted` | WU `server/src/external/launch/claim-executor-permissions.ts:1-111` | section 4b |
| PTY is a shell, the browser types `claude` into it; reaper after 12 h; no last-input time | WU `server/src/terminal/routes.ts:199`, `terminal/idle-reaper.ts:42`, `terminal/pty-manager.ts:260,920-938`, `client/src/components/terminal/useAutoLaunch.ts` | AS-1, 5a |
| Inbox `lead_question`, answered by PATCH `poFeedback` | WU `server/src/external/inbox/_lead.ts:1-50` | carrier for proposals, approvals, messages |
| Codex watcher writes into a session via `ptyManager.write` | WU `server/src/core/codex-task-watcher.ts:272-283` | mechanism for 5a and AS-17 |
| WU writes LW files directly: `PUT /api/external/org/file` (allowlist `~/.claude/leads/**`, If-Match, tmp+rename); lead creation writes charter → daemon-config → org-chart under a lock | WU `server/src/external/org/file-write.ts:1-20`, `external/org/commit-writes.ts:1-11` | becomes a Leadwright CLI call (6c) |
| WU spawns a leadwright script from a configured checkout (`leadwrightCheckoutRoot`, Windows-safe `core/win32-spawn.ts`, fail-closed when unset) | WU `server/src/config.ts:101-110`, `server/src/core/leadwright-preflight-transport.ts` | **the precedent for every WU → LW CLI call in this campaign** |
| WU store: `schemaVersion: 4`, loader accepts v1-v4, migrate on next write, proper-lockfile, re-read + merge under lock, tmp+rename | WU `server/src/core/sdk-sessions-store.ts:4-20,253` | same pattern for 6b |
| LW atomic write and file locks | LW `lib/atomic-write.ts`, `lib/file-locks.ts` | reuse in 6b |

## 2. Binding operator decisions (2026-11-29)

1. One pattern for everything an assistant wants from the operator: **Approve, Decline, Discuss**, identical in the
   inbox and on the assistant page (AS-19). Only ordinary session questions keep "Answer in the terminal".
2. Org chart on a light grey surface (`--g100`).
3. Assistant page: the skill name is the link to the SKILL.md (read view); a single Edit opens the wizard's skill step.
4. Stage chosen at creation, default watches. Approver on every assistant; never its own approval, not even in acts.
5. Assistants message each other, as a path of its own. Status inactive / archived.
6. "Approved" is not a Supabase status but Leadwright-owned state (section 6).
7. **No dependency between acts and Control**: only a hint "Better put the skill under control" with a Fix action,
   never a block.
8. "Trust its approvals" per pair, only the operator switches it; a warning when fewer than 10 approvals were
   confirmed unchanged, no hard block.
9. Write guard as in 4b.
10. Minimum interval 1 min; fold learnings only on the operator's click, the inbox reminds from 5 lines; "you are
    typing" = input within the last 30 s.
11. "Never its own approval" is **soft in v1**: the CLI checks `LEADWRIGHT_ASSISTANT`, every attempt is audited, the
    guard blocks Write/Edit on the file. A hard boundary (daemon socket with its own token) only once an acts
    assistant really publishes.
12. **One file** `leadwright.json` with **one lock**.
13. Restore from archive: as `inactive` with the old stage; the operator switches it active.
14. Also binding from earlier rounds: one session per campaign; sessions start without the operator; "all assistants"
    needs the operator's OK; learning lines with If-Match; evidence quote; one skill per assistant; tick every minute
    is code only; the inbox never sends, the assistant sends after the operator's approval; triage merge = amend +
    dismiss; tools AskUserQuestion, Skill, Task, Web; campaign answers in the terminal; wizard and edit use the same
    fields; skill-check stays independent; fold the learnings list.

## 3. Skill, stages, tools

- Beat: `claude --restricted`, read/write tools, guard via `--settings` (LW `lib/lead-spawn.ts:93,250`); the packet
  carries the SKILL.md. An assistant **task** starts with the skill as the first prompt line `[CLI behaviour —
  verified by the spike, WU unit S]`.
- No assistant changes its own skill, settings, stage or status, and none approves its own output.

### 3a. Stages

| Stage | May | Approver |
|---|---|---|
| watches | read and learn | greyed out |
| proposes | proposals into the inbox; output as a proposal | default you |
| acts | create and claim tasks; send as an observer; send messages to assistants | you or superior, never itself |

Today a lead in no list is full (LW `daemon/config-lead-access.ts:42-48`). New: `stage` on the record; missing means
watches. Existing full leads are migrated once to `acts`. Cap in acts: **5 tasks per beat**. Control hint (decision 7).

### 3b. Tools and write guard

Tool list of an assistant task: Bash, Read, Write, Edit, Glob, Grep, AskUserQuestion, Skill, Task, WebFetch,
WebSearch, `--permission-mode dontAsk`, without `--restricted` (WU `claim-executor-permissions.ts:35-47,82-89` today
lists only the first six). Risk: web content in a session with Bash.

Guard for assistant tasks: the same PreToolUse hook via `--settings` in the launch. Write/Edit is refused on:
1. everything under `leadsRoot` (so `leadwright.json`, learnings, audit, `principal.md`), except the assistant's own
   working folder;
2. the daemon config actually loaded (also when it lives outside via `--config`);
3. **the skill folders of all assistants**, not just its own. Skill changes run only through the skill-check task,
   which the guard exempts.
Bash is not checked (known gap). Mitigation: Leadwright state only through the CLI with checks (6c), and
`control.py check` reports changed skills (hint, not block).

## 4. Requirements

Carried over (earlier rounds): AS-1 tasks as normal sessions; AS-2 tick; AS-3 "whose session"; AS-4 closing step with
evidence quote; AS-5 creating tasks only in acts; AS-6 observer via 5a; AS-7 triage merge + fix now (**stopped, unit
13**); AS-11 edit learning lines; AS-16 fold learnings.

| ID | Requirement | Acceptance |
|---|---|---|
| AS-12 | **Model.** Assistant record: `skill`, `reports_to`/`manages`, `stage` (default watches), `wake` (exactly one of `schedule`/`event`), `output: {name, check?}`, `approver` (`"you"` or the id in `reports_to`; never its own id), `readRoots`, `writeRoots`, `budget`, `status`. Dropped: `charter_path`, `projects`, `allowed_skills`, `escalation_target`, `paused`. Packet and drift hash carry the SKILL.md. | Given `approver` is the assistant's own id, or an assistant that is not its superior, validation rejects the record and names it. |
| AS-13 | **Wizard** (mockup 9). (1) what should it do; (2) pick a skill or a new one; (3) skill check as a task; the result shows what the skill does in the skill-check format: purpose (max 80 words), CAP-n (1-5), SCN-n (1-5), NG-n (up to 5, the operator ticks which stay) (SC `scripts/skill_intent.py:1-20,185`); plus what it changed; (4) wake (schedule or event from the picker in 1.5), output, stage (default watches), approver (greyed in watches, default you); (5) name, place, roots, budget. Result: assistant + skill commit in the skills repo. | Given the operator picks proposes and wake "Content plan approved — Content planner", the assistant is in proposes with `wake.event = {type: output_approved, from: content-planner}` and `approver = "you"`. |
| AS-14 | **Edit on the assistant page**: every wizard setting has an Edit opening the same wizard step as a dialog (job/skill, approver, wake + output, stage switchable directly, roots, budget, status). A skill change always goes through the skill check. Writes go through Leadwright with If-Match. | Given the operator changes the wake in the dialog and a second writer was faster, the operator gets 412 and the new state. |
| AS-15 | **Output and approval.** Output status `draft → proposed → approved \| rejected`, with `approvedBy`, time, reason. The creator sets at most `proposed`; only the approver sets `approved` (CLI checks identity). If the approver is an assistant: it is woken, its Approve becomes a proposal to the operator; only the operator's confirm sets `approved` (unless "trust its approvals" is on). `approved` wakes the subscribers. | Given the writer sets its own draft to `approved`, the CLI refuses and the audit names it. Given the planner approves and the operator confirms, the next tick wakes the publisher exactly once. |
| AS-17 | **Messages between assistants.** `leadwright message send --to <assistant> --text … [--about <output-id>]` from a task; Leadwright stores it in `leadwright.json` and wakes the recipient (internal wake reason). If the recipient has a running session it watches, the text goes in through the 5a route ("(from Content planner) …") with the same checks. Reply with `message reply`. A sender in proposes: the message first sits as a proposal in the operator's inbox. Brake: at most 3 rounds per pair and topic, then inbox. Shown on both assistant pages under "Doing now". | Given the planner (acts) asks the PO assistant "can we publish like this?", the PO assistant is woken on the next tick, its answer is at the planner, both are in the audit. Given round 4, it lands in the inbox. |
| AS-18 | **Status.** `active` / `inactive` (no beat, no wake, grey in the org chart) / `archived` (not in the org chart, list "n archived assistants", history, outputs and audit stay; "Restore" sets inactive with the old stage). Subscribers of an inactive assistant show "wakes on an inactive assistant". Migration: `paused: true` → `inactive`. | Given the operator archives an assistant, it is missing from the org chart, its audit is readable, and Restore brings it back grey. |
| AS-19 | **Approve, Decline, Discuss.** Every assistant entry waiting for the operator (proposal, output to approve, an assistant's question, a proposed message) has the same three actions, always visible (like reminders today: `.inbox-row.is-rem .triage-row-actions{visibility:visible}` in the compiled `app.css`), also on a phone. Approve and Decline (with reason) set the status in `leadwright.json` via the CLI; the assistant is woken and acts. Discuss opens the session the entry came from (terminal). Inbox and page never write into a session; `inbox-no-writepath` stays. One shared component `AssistantItemActions`, light and dark tone, used in the inbox row, the inbox detail sheet and under "Waiting for you". Ordinary session questions keep "Answer in the terminal" (WU `client/src/pages/inbox/InboxResumeButton.tsx:1-15`). | Given a content plan waits, inbox and planner page show the same three buttons; Approve sets `approved` and wakes the planner without anything typed into its session; Discuss opens exactly its session. Given an ordinary session question, only "Answer in the terminal" shows. |
| AS-8 | **Org page** (mockup 6): chart on `--g100`; the operator as a node in the same style at the top; node: name, stage, state, one line (no output text); inactive grey dashed; link to the archived ones. | Given an inactive assistant, it is grey dashed in the tree. |
| AS-9 | **Assistant page** (mockup 7): header = skill; the skill name is the link and opens the SKILL.md read-only in the existing viewer (WU `client/src/components/org/OrgDocViewerModal.tsx:1-8`) — the file lives in the skills repo outside `leadsRoot`, so the viewer needs a read path through the Leadwright CLI; one Edit opens the wizard's skill step; no separate "Open SKILL.md" button, no "Edit its job" in the header; control hint with Fix; "Waiting for you" uses AS-19; settings with an Edit per row; Doing now; What it learned (+ Fold); What it finished: the last 5 + "More…" opens a dialog with all. | Given 12 outputs, the page shows 5 and the dialog 12. |

### 4a. Write path into a session (5a) and loop brake (5b)

Route `POST /api/external/tasks/:id/answer`, called only by the daemon (daemon token, like the claim token); the task
→ observer mapping (`watchedBy`) lives in a file only the operator writes; `turnRef` (id of the last transcript entry or
the question's `tool_use_id`) is compared against the current JSONL → 409 if anything moved; `lastInputAt` per PTY:
input from the writer within the last 30 s → 409 "operator is typing"; menus (AskUserQuestion) answered by option
number only when the answer equals an option, otherwise refused (stay in propose); origin prefix "(from <assistant>) ";
text sanitised (strip ESC, `\x03`, interior `\r`), sent as bracketed paste, length-capped, exactly one trailing `\r`;
409 always carries a reason; every send is audited and shown as one line in the target task's Mission activity. AS-17
uses the same route for messages into a running session. Brakes: one answer per `turnRef`, 3 per target session per
hour, 3 rounds per assistant pair and topic (messages and approval rounds), 20 wakes per day; counters live in
Leadwright state, never in the beat; on hitting a brake the stage falls back to propose for that session and the audit
records `loop_brake_hit`.

## 5. Data: Leadwright owns its state

### 5a. New: `<leadsRoot>/leadwright.json`

```
{ "schemaVersion": 1,
  "assistants": { "<id>": { "rev": 7, "name", "skill", "reports_to", "stage", "wake", "output", "approver",
                            "readRoots", "writeRoots", "budget", "status", "trustApprovals": { "<id>": true } } },
  "outputs":    { "<output-id>": { "rev", "assistant", "name", "ref", "status": "draft|proposed|approved|rejected",
                                   "approvedBy", "proposedBy", "at", "reason", "taskId" } },
  "messages":   { "<msg-id>": { "from", "to", "about", "text", "at", "state": "proposed|sent|answered|refused" } } }
```

- Same pattern as the WebUI store: `schemaVersion`, loader accepts older versions, migrate on the next write; write
  under a file lock (`lib/file-locks.ts`), re-read under the lock, tmp+rename (`lib/atomic-write.ts`). If-Match per
  record via `rev`.
- Text stays text: `principal.md`, org documents, learnings, `audit.jsonl` stay files.
- The daemon config keeps only daemon/host settings (intervals, paths, sync roots); stages and roots per lead move to
  `assistants`. The guards keep re-reading on every tool call, now from `leadwright.json`.
- One-time migration: `org-chart.json` + stage lists + roots → `assistants`; `org-chart.json` stays as a backup and is
  no longer read.

### 5b. Who writes: only Leadwright

- The Leadwright CLI (`leadwright state …`, `leadwright output …`, `leadwright message …`) is the only writer; it
  validates (schema, AS-12/15/17 rules), locks, writes atomically, writes the audit.
- The WebUI calls the CLI (same transport as `leadwright-preflight-transport.ts`) instead of `PUT
  /api/external/org/file` and `commit-writes`; edit dialogs send `--if-match <rev>`, 412 on conflict.
- Skills set output status only via `leadwright output propose|status`, never via a product field. A publishing skill
  asks `leadwright output status <id>` before publishing and publishes only `approved`.
- Identity: the launch sets `LEADWRIGHT_ASSISTANT=<id>`; the CLI refuses `approve` when the caller created the output.
  The operator's approvals come through the WebUI with the local token. The token is readable from any Bash, so this
  is not a hard boundary (decision 11).

## 6. Skill check: what Leadwright uses

The skill-check repo (`shipwright-skill-check`, SC) stays independent and is **not changed** by this campaign.
- Reuse (CLI with JSON, through a LW adapter): scan + authoring limits (`check_skills.py`), instruction list + classes
  (`derive_requirements.py`, `classify_acs.py`), scoring (`skill_score.py`), **intent** (`skill_intent.py`: purpose,
  non-goals, capabilities, scenarios, ids NG-/CAP-/SCN-n, fingerprint, `write`/`confirm`/`diff`/`assign`; SC commit
  c3eaeff of 2026-11-28), `trace_check.py`, `enforce.py`, `control.py on|check` (SC `scripts/control.py:2-20,88-96`).
- Do not take over: the server and view (port 3921), chat steering, transcript evaluation, fixed paths.
- Leadwright's own part: declared output with a check script; fixed choices become arguments; an input reference to
  another assistant's output.
- Control: hint + Fix only (decision 7). `control.py check` runs before every acts task only to keep the hint current;
  exit 1 changes nothing about the start.

## 7. Out of scope

Built-in chat; publishing without a task; budget gate for sessions; a new triage UI; changes to SC; several wakes;
projects for assistants; approval chains over more than one level; PO assistant and determinism watcher.

**Skills are out of scope for this campaign (operator, 2026-11-29).** No skill is created or adapted here; no
assistant is set up. The operator will create assistants and their skills later himself through the new wizard, to
experience the UX. When existing skills are adapted later, they **must keep working without Leadwright**, and the old
version goes to the skills archive first.

## 8. Not verified yet (the spike, WU unit S, answers these first)

An interactive `claude` command template started in a server-side PTY without a browser; AskUserQuestion menu keys in
the PTY; the skill as the first prompt line in an interactive session (the beat path proved a `/`-first prompt is
dispatched as a slash command in `-p` mode — LW `lib/lead-spawn-exec.ts` `buildBeatPrompt`); the PreToolUse guard via
`--settings` without `--restricted`; how long `control.py check` takes; whether WU's CLI calls run on Windows without a
shell window. **If the spike disproves an assumption, the orchestrator adapts the dependent units (smallest honest
change) before they start, and records it in this brief.**

## 9. Units

Each unit is one `/shipwright-iterate`, built by a sub-iterate-runner, done only when merged with green checks.
Complexity is a floor. "LW + WU" spec units are split into one unit per repo. Cross-repo edges cannot be expressed in
`depends_on` (it only knows ids of its own campaign); the orchestrator enforces them (section 10).

### 9a. Leadwright (`leadwright`, campaign `assistant-sessions`)

| ID | Title | Covers | Floor | depends_on | Cross-repo wait |
|---|---|---|---|---|---|
| D1 | `leadwright.json` store, schema and migration | 5a, AS-12 schema, AS-18 field | medium | - | - |
| D2 | Leadwright CLI: `state`, `output`, `message`, `skill show` | 5b, AS-14 If-Match | medium | D1 | - |
| 0A | Daemon reads assistants from `leadwright.json`; status gates beats | AS-12, AS-18, 1a | medium | D2 | - |
| 0B | Skill instead of charter (packet, drift hash, FR-04.13 superseded) | AS-12 | medium | 0A | - |
| 2 | Tick 60 s, wake, internal wake reasons, events incl. `output_approved` | AS-2 | medium | 0B | - |
| 3 | Stage on the record, migration, 5 tasks per beat | 3a, AS-5 | medium | 0B | - |
| 8 | Skill-check adapter incl. intent and control status | 6 | medium | 0B | - |
| 4C | Write guard for assistant tasks | 3b | medium | 0B | - |
| 4B | Launch path through the WebUI PTY route; executor liveness | AS-1 | medium | 4C | WU 4A merged |
| 5 | Closing step with `output propose` | AS-4 | medium | 2, 4B | - |
| 6 | Output and approval rules; "trust its approvals" | AS-15 | medium | 3, 5 | - |
| 9 | CLI support for wizard and edit (create, update, wake picker, skill-check task) | AS-13, AS-14 | medium | 8, 4B | - |
| 10 | Learnings CLI: edit lines with If-Match, fold | AS-11, AS-16 | medium | 9 | - |
| 12 | Observer: answers a watched session via 5a, inbox proposal, brakes | AS-6, 4a | medium | 2, 3 | WU 11 merged |
| 7 | Messages between assistants | AS-17 | medium | 6, 12 | WU 11 merged |

Deviations from the spec's dependency table, each the smallest honest change: D split into D1/D2 and 0 into 0A/0B
(each half is already medium; one unit would be large, which a campaign runner refuses). LW 9 additionally waits for
4B, because the wizard's skill check runs **as a task** and tasks start through 4B. LW 7 waits for 12 instead of only
WU 11, because both build on the same send path and brake counters, and 12 builds them first.

### 9b. WebUI (`shipwright-webui`, campaign `assistant-sessions`)

| ID | Title | Covers | Floor | depends_on | Cross-repo wait |
|---|---|---|---|---|---|
| 1 | Board: "whose session", purple pill | AS-3 | small | - | - |
| S | Spike: server PTY, AskUserQuestion, menu keys, guard without `--restricted` | AS-1, 3b, 8 | small | - | - |
| 4A | Server-side start of a task in a PTY; assistant tool list; guard settings; reaper grace | AS-1, 3b | medium | S | - |
| 11 | Route `POST /api/external/tasks/:id/answer`, `lastInputAt`, `watchedBy` | 4a | medium | 4A | - |
| 14A | Org page incl. inactive and archived | AS-8, AS-18 | medium | - | LW 0A merged |
| 14B | Assistant page (read), control hint, More dialog, skill link | AS-9 | medium | - | LW 0B and LW 8 merged |
| 6 | Approval route through the CLI; "trust its approvals" with warning | AS-15 | medium | 14B | LW 6 merged |
| 14D | `AssistantItemActions` (Approve/Decline/Discuss) in inbox and page | AS-19 | medium | 6 | - |
| 9A | New wizard (mockup 9) through the CLI | AS-13 | medium | - | LW 9 merged |
| 9B | Edit dialogs on the assistant page, If-Match / 412; control Fix | AS-14, AS-9 | medium | 9A, 14B | - |
| 10 | Fold learnings: button and inbox reminder | AS-16 | small | 14B | LW 10 merged |
| 14C | Edit learning lines through the CLI; retire the generic file PUT | AS-11, 5b | medium | 10, 9B | - |
| 12 | Observer proposals in the inbox with AS-19 actions | AS-6 | medium | 14D, 11 | LW 12 merged |
| 7 | Messages on the assistant pages and as inbox proposals | AS-17 | small | 14D | LW 7 merged |

### 9c. Stop list (not built in this campaign)

- **13** (shipwright + WebUI, `--by` for triage amend/dismiss, AS-7): the operator must fix something in shipwright
  first and give the go.
- **15** (live run with real assistants through the wizard): done together with the operator later.
- Former skill units **K1-K5**: removed from scope (section 7).

Hard rules for every unit: never start the Leadwright daemon or any real lead/assistant; never install the
`session_waiting` hook; live CLI tests (`LEADWRIGHT_LIVE_CLAUDE_TESTS=1`, new files added to
`scripts/live-test-manifest.ts`) and the spike are allowed. Everything written into a repo is English. Commits carry no
`Claude-Session:` trailer.

## 10. Cross-repo ordering (enforced by the orchestrator)

| Waiting unit | Waits for |
|---|---|
| LW 4B | WU 4A merged |
| LW 12, LW 7 | WU 11 merged |
| WU 14A | LW 0A merged |
| WU 14B | LW 0B and LW 8 merged |
| WU 6 | LW 6 merged |
| WU 9A | LW 9 merged |
| WU 10 | LW 10 merged |
| WU 12 | LW 12 merged |
| WU 7 | LW 7 merged |

Mechanism: before each `next-batch` the orchestrator marks every not-yet-unblocked waiting unit `held` (`loop_claim.py
mark --status held`, reason "cross-repo wait: <repo> <unit>") and marks it `pending` again once the named PR is merged
on the other repo's `origin/main`. A unit's brief must state the exact other-repo contract it consumes (CLI command and
JSON shape, route and payload), read from the other repo's merged code, never from this brief alone.

Critical path: WU S → WU 4A → LW 4B → LW 5 → LW 6 → WU 6 → WU 14D → WU 12 / WU 7. LW D1 → D2 → 0A → 0B runs in
parallel with WU S → 4A.
