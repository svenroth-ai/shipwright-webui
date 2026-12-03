# Campaign brief: a wake starts a session (`wake-session`, WebUI part)

Date: 2026-12-03. Status: **rev 1** (revised after the plan-review cascade of 2026-12-03), campaign definition only, nothing built. Branch strategy: `serial`.

This is the WebUI (WU, shipwright-webui) part of a two-repo campaign with Leadwright (LW). It holds only what the
WebUI units need. Leadwright keeps its own, fuller brief; where this brief names a Leadwright contract, the WebUI unit
reads that contract from Leadwright's merged `origin/main` (read-only `git fetch`), never from this text alone. Unit
details: `2026-12-03-wake-session-UNITS.md` next to this file.

Precedence: where this brief and a unit file disagree, this brief wins; where this brief and the code disagree, **the
code wins and the unit records the gap**. Paths were read on `origin/main` at `7b38105` (2026-12-03) and must be re-read.

## 1. Goal

Leadwright stops running a one-shot background model run ("beat") when an assistant wakes. Instead its daemon creates
an internal **wake task**, claims it and starts it as an interactive Claude Code session in the task's terminal,
through the WebUI's existing start route (campaign `assistant-sessions`, WU 4A1 to 4A3). The operator can join that
session, discuss, and say **Go**. An assistant's **stage** (`watches` / `proposes` / `acts`) limits what its session may
do; Leadwright enforces the stage. The WebUI's part: run wake tasks without cluttering the board, let an approved
proposal execute, and (optionally) show the operator a trust hint.

## 2. Decisions that bind the WebUI units

1. A wake task is an ordinary task with `leadTaskKind: "wake"`, created by Leadwright's daemon (daemon token),
   claimed by the assistant, started through `POST /api/external/tasks/:id/start-in-terminal`, closed by `task done`.
   Claim, liveness and closing work as for a card task.
2. Leadwright never starts a second session for an assistant while one runs; the WebUI needs no logic for that.
3. **Go executes.** In the Inbox the Approve button is the Go: approving a proposal executes it (create the task,
   send the answer, deliver the message, approve the output). In the session the operator's words are the Go;
   Leadwright handles that path. For a watcher in stage `proposes`, an operator-approved answer is now sent; the
   answer route's `assistant_not_acting` refusal no longer applies to such an item.
4. Stage `acts` is only ever switched by the operator by hand. Nothing in this campaign switches a stage.
5. Standing rules from `assistant-sessions`: the WebUI reads `leadwright.json` directly and writes only through the
   Leadwright CLI; the operator secret stays in the WebUI server; operator-acting routes keep the existing
   trusted-origin guard.

## 3. Today (re-read before use)

| Topic | Where | Fact |
|---|---|---|
| Start route | `server/src/external/assistant-start/start-route.ts:1-40` | Starts an existing claimed task from Leadwright's `task-launch-spec`; refusals listed in its header (unclaimed, done, untrusted folder, ...). |
| Answer route | `server/src/external/assistant-answer/answer-route.ts`, `answer-reasons.ts`, `server/src/contracts/answer.contract.json` | Answers only for a watcher in stage `acts`; otherwise `assistant_not_acting`. |
| Approvals | `server/src/routes/org-approvals.ts` | `item approve` through the CLI with the operator secret; an in-flight key per decision. |
| Task create | `server/src/external/tasks/create.ts:36-209`, `task-lead-kind.ts:31`, `task-claim-on-disk.ts:63`, `assistant-task.ts` | The create handler itself checks no token (whether a middleware does: WU 4 answers); unknown `leadTaskKind` values are dropped. |
| Leadwright vendor | `server/src/vendor/leadwright/` | Vendored CLI contract; behind Leadwright `origin/main` after `assistant-sessions` (carried over). |

## 4. Wake tasks (WU 4)

- Create: `POST /api/external/tasks` with `leadTaskKind: "wake"` only with a valid daemon token; any other caller
  with that kind is refused. Every create (any kind) may carry an idempotency key of the form
  `<kind>:<assistant>:<id>`; the WebUI stores it on the task with a hash of the request body and keeps it across a
  restart; a repeat with the same key and body returns the existing task, a different body answers 409. First
  questions for the unit: do create or start require a project or a backlog entry, and does a middleware already check
  a token on create? Make a wake task work without a project, or with one fixed internal value, and record which.
  Leadwright records every wake task it creates and launches only recorded ones.
- Start: the start route accepts a claimed wake task; the launch comes from Leadwright's `task-launch-spec` for kind
  `wake` (Leadwright unit 2 publishes it; if Leadwright bumps its CLI contract version for it, re-vendor and pin).
- Liveness behaves as for a card task and also reports `lastActivityAt` (last terminal input or output); `task done`
  closes the task and ends its terminal process. A close route that only the daemon token may call marks a wake task
  done and ends its terminal; Leadwright uses it for sessions that run too long or sit idle.
- Callers: the start, liveness and close routes set a verified caller (daemon or operator) in the request context,
  not header presence alone.
- Visibility: wake tasks are hidden from the board and backlog lists; the assistant page shows a running one under
  "Doing now", with its terminal reachable (the operator joins the session there), and a stuck one as stuck.
- Retention: up to 20 wake tasks per assistant per day can accumulate; hide done ones and decide pruning (recorded).
- A gated live test starts one wake task with a real `claude` in temp folders and records the start time and the
  first-turn cost; the orchestrator reports both to the operator.

## 5. Go executes (WU 5)

- Answer route: accept a `proposes` watcher's answer only when Leadwright's daemon sends an `itemId` whose
  `watcher_answer` item in `leadwright.json` the operator approved (in the Inbox or in the session) for this task and
  turn reference, that was not sent before (used item ids are stored), and whose recorded sha256 equals the sha256 of
  the text sent. The item may be `approved` or `executing` (Leadwright marks it `executing` before posting). The used
  item id is stored durably (it survives a restart) as `writing` **before** the text is written to the terminal and
  marked `written` after, so an answer is written at most once; a replay of a `written` id answers `already_sent` with
  the original result, as a success, and a replay of an id still `writing` answers `send_indeterminate` and writes
  nothing. Otherwise
  `assistant_not_acting` (or a new documented reason). Bump the answer contract version (Leadwright unit 5 consumes
  it).
- Leadwright executes an approved proposal in a later step and may retry it; task create dedupes on the idempotency
  key (WU 4), the answer route on the item id.
- Inbox: Approve says what it executes; a `task_proposal` item (new Leadwright item kind) gets Approve, Decline and
  Discuss; Approve sends `item approve --if-match <rev>` (Leadwright 3B accepts it, Leadwright 5 makes it mandatory) and shows the current state on
  a conflict; a watcher answer shows its full text, length and hash before Approve (Leadwright 3B fields); an item
  decided in the session shows the operator's consent turn text; a structured notice flag replaces matching reason
  wording (old wording kept as fallback).
- Double execution: because Approve now executes, a retry must never start a second `item approve` while the first
  child process still runs (carried over below).

## 6. Trust indicator (WU 9, optional)

"N proposals in a row approved" on the assistant page of a `proposes` assistant, computed from the decided proposal
items in `leadwright.json` (Inbox approvals and in-session Go both count; the first declined one stops the count). A
hint only; nothing switches.

## 7. Units and cross-repo ordering

Every unit has complexity floor `medium` on purpose: the external plan and code reviews trigger at `medium`+ and the
operator wants both on every unit.

| Id | Title | FR | Floor | depends_on | Waits for Leadwright |
|---|---|---|---|---|---|
| 4 | Wake tasks: create (daemon only, idempotent), start, hide, close | FR-01.78 | medium | - | LW 2B |
| 5 | A proposing watcher's approved answer is sent once; Approve executes | FR-01.79 | medium | 4 | LW 3A, LW 3B |
| 9 | Trust indicator (optional) | FR-01.80 | medium | 5 | LW 5 |

FR ids are the next free ones on `origin/main`; a runner that finds one taken takes the next free id and records it.
Leadwright's own units wait for WebUI units too (LW 3A and LW 4A wait WU 4, LW 5 waits WU 5). The first Leadwright unit is a
measurement that gates the whole campaign; if it fails, Leadwright's orchestrator holds its units and stops, the
WebUI units' waits become failed (7b), and the WebUI orchestrator holds them and reports.

The cross-repo wait protocol is the one of `assistant-sessions` (its brief section 10, in this folder), with this
campaign's table. It overrides campaign-mode step 3a and step 4: never sweep or Finalize while a wait is open.

### 7a. Machine-readable wait table

```json cross-repo-waits
{
  "version": 1,
  "campaign": "wake-session",
  "repos": {
    "leadwright":       { "path": "C:/01_Development/leadwright",       "campaignWorktree": "C:/01_Development/leadwright/.worktrees/campaign-wake-session" },
    "shipwright-webui": { "path": "C:/01_Development/shipwright-webui", "campaignWorktree": "C:/01_Development/shipwright-webui/.worktrees/campaign-wake-session" }
  },
  "waits": [
    { "repo": "shipwright-webui", "unit": "4",  "needs": [ { "repo": "leadwright", "unit": "2B" } ] },
    { "repo": "leadwright",       "unit": "3A", "needs": [ { "repo": "shipwright-webui", "unit": "4" } ] },
    { "repo": "leadwright",       "unit": "4A", "needs": [ { "repo": "shipwright-webui", "unit": "4" } ] },
    { "repo": "shipwright-webui", "unit": "5",  "needs": [ { "repo": "leadwright", "unit": "3A" }, { "repo": "leadwright", "unit": "3B" } ] },
    { "repo": "leadwright",       "unit": "5",  "needs": [ { "repo": "shipwright-webui", "unit": "5" } ] },
    { "repo": "shipwright-webui", "unit": "9",  "needs": [ { "repo": "leadwright", "unit": "5" } ] }
  ]
}
```

### 7b. Satisfied, failed, open

A need `{repo, unit}` is satisfied iff the other repo's `<campaignWorktree>/.shipwright/loop_state.json` has the unit
`merged` with a non-empty `merged_commit` **and** `git -C <path> fetch origin main` plus `git -C <path> merge-base
--is-ancestor <merged_commit> origin/main` exits 0; anything else is not satisfied (fail closed). A need is **failed**
when the needed unit is `failed`, or `held` with a `reason_code` other than `cross_repo_wait` (for example
`gate_failed`), or the other loop is `finalized` without it merged; then the waiting unit is marked `held` with
`reason_code: cross_repo_prereq_failed` and reported. An **open wait** is a `pending` unit (or one `held` with
`cross_repo_wait`) with an unsatisfied need. The loop steps (readiness first, hold W only around `next-batch`, flip
back immediately, exit 2/4 with an open wait = wait, Finalize only with no open wait, every (re)started loop re-arms
`cross_repo_wait` holds before its first wave) are those of `assistant-sessions` section 10c.

The WebUI loop has nothing to do until Leadwright unit 2B has merged.

## 8. Hard rules for every unit

Never start the Leadwright daemon, any assistant or the production WebUI server; never install the `session_waiting`
hook. Tests use temp folders and never write into the real `~/.shipwright-webui` or `~/.claude/leads`. Live tests only
behind this repo's live-test gate and manifest, excluded from CI. Repo content English. Commits carry no
`Claude-Session:` trailer. Leadwright is read-only from here.

## 9. Operator-only live proofs

- A real wake session end to end with Leadwright (after Leadwright unit 5): Approve in the Inbox executes once.
- Before a release: the phone check through the Tailscale URL (Inbox Approve, a running wake session visible).
- Still open from `assistant-sessions`: the 4A3 live proof (answer route against a real `claude` session, gated
  `answer-route.live.test.ts`, trailing-backslash submit). No WebUI release containing 4A3 before it has run.

## 10. Carried over from `assistant-sessions` (only what belongs here)

- WU 4: the vendored Leadwright CLI contract is behind Leadwright `origin/main`; record the minimum compatible
  revision and add a compatibility check.
- WU 4: the start caller check (`startCallerOf`) should set a verified caller in context; confirm that Leadwright's
  liveness poll sends its token.
- WU 5: the in-flight key of an approval should be released only after the Leadwright child process has closed (with
  a hold cap), with a timeout-path test, so a repeated Approve never overlaps a running one.
- WU 5: no structured notice flag on a `watcher_answer` item (the WebUI matches two reason wordings); the preview is
  capped at 600 characters while Approve sends the full answer; `--if-match` and `rev` on approve. Leadwright unit 3
  adds the fields; WU 5 uses them.
- Everything else on the `assistant-sessions` close-out list stays there.
