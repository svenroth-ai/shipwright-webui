# Iterate Spec: 14b-assistant-page

Run-ID: iterate-2026-12-01-14b-assistant-page · Campaign: assistant-sessions, unit WU 14B ·
Complexity: medium (floor) · Branch: iterate/campaign-14B-assistant-page (serial, off origin/main ae407786f)

Real spec: `.shipwright/planning/campaigns/2026-11-29-assistant-sessions-BRIEF.md` rev 3
(AS-9; decisions 2a.3 and 2a.7; section 6). Approved mockup: PR #639,
`origin/docs/lead-sessions-mockups:.shipwright/planning/campaigns/lead-sessions-mockups/07-assistant.html`.

## Goal

One read-only page per assistant (route `/org/assistants/:assistantId`; reads under `/api/org/leads/:leadId/{page,skill,control-status}`): the header names it and
whom it reports to and steers; the job card shows the skill, whose name opens the SKILL.md read-only
in the existing viewer through `leadwright skill show`, and the control hint from
`leadwright skill control-status`; then Settings (one row per wizard setting, each Edit placed),
Doing now, Waiting for you (placeholder), What it learned (+ Fold placeholder) and What it finished
(the last 5 + More, a dialog with all). Phone: a back arrow in the header; the columns stack.

## Contract (consumed from Leadwright; read-only)

Read from leadwright `origin/main` (LW 0B b37ef09 #166, LW 8 a846823 #169), never from the brief alone:

| What | Where | Shape used |
|---|---|---|
| `leadwright skill show <id>` | `lib/leadwright-cli-contract.ts` (`replies["skill show"]`), `daemon/leadwright-cli-commands.ts` `skillShow` | ok reply `{contractVersion: 1, ok: true, command: "skill show", id, skill, skillMdPath, text}`; refusals: not-found 6 (no assistant / skill), denied 5 (`skill-outside-roots`), validation 3 (`skill-md-too-large`, 128 KiB cap), failed 1, invalid-state 7 |
| `leadwright skill control-status <id>` | `lib/leadwright-cli-contract-skill.ts` (`replies["skill control-status"]`), `daemon/leadwright-cli-skill.ts` | ok reply `{..., command: "skill control-status", id, skill, skillDir, durationMs, underControl, changedSinceControl, lines}`; exit 0 in all three control states (the reply carries the state, never the exit code); no `skillCheckRoot`: failed 1 with `error.reason: skill-check-root-unset` |
| contract version | `lib/leadwright-cli-contract.ts` `LEADWRIGHT_CLI_CONTRACT_VERSION = 1`; exit codes ok 0 .. busy 8 | checked on every reply by WU B2's client (`server/src/core/leadwright-cli-client.ts`) |
| `leadwright.json` `outputs` | vendored `server/src/vendor/leadwright/leadwright-state.schema.json` (`$defs.Output`, unchanged since B1) | `{rev, assistant, name, ref?, status: draft\|proposed\|approved\|rejected, at, approvedBy (approved), reason (rejected), proposedBy?, taskId?}` |

Both CLI commands are reads: no operator secret, no operator-route guard. LW unit 3 (watched projects
on the assistant record) is not merged, so the vendored state schema is not re-vendored.

## Acceptance Criteria

Frozen pre-build (`iterate-2026-12-01-14b-assistant-page/ac-record.jsonl`, owner FR-01.71):

1. Given an assistant that has finished twelve outputs, when the operator opens that assistant's page,
   then the page lists the five newest under What it finished, and More opens a dialog that lists all twelve.
2. Given the assistant page, when the operator clicks the skill name in the header, then the skill's
   instructions open read-only in the existing document viewer, with a loading state while Leadwright reads it.
3. Given an assistant whose skill is not under control, when its page loads, then the hint Better put
   the skill under control shows; given a skill that is under control, the hint does not show, and
   nothing is ever blocked by it.

## Spec Impact

- **Classification:** modify
- **ADD:** none
- **MODIFY:** FR-01.71 — the Org pages gain one page per assistant (three new acceptance criteria above)
- **REMOVE:** none

## Design Notes

- Layout follows mockup 07 (desktop 1366 / phone 390): `PageHead` title = name, sub = "Reports to …
  · steers …", actions = a back arrow link to `/org` ("Org" label from `sm` up). Job card reuses the
  Ship's Log `.log-mast glass-card`; sections reuse `.sheet` / `.sheet-h` / `.logentry` / `.le-*`
  inside a `.ships-log` scope whose two-pane grid is switched off inline (this page scrolls as one
  route body, CLAUDE.md rule 27). Two columns from `lg` (2fr / 1fr), one column below.
- The skill name is the link (decision 2a.3); there is no "Open SKILL.md" button and no "Edit its job".
- Edits (job + six settings rows), the control Fix and Fold are rendered disabled with the title
  "Not available yet: this arrives with a later update" (`LaterButton`) — wired by WU 9B (Edits, Fix)
  and WU 10 (Fold). Stage is shown as three read-only segments; status as text (Make inactive /
  Archive belong to 14A / 9B).
- Every CLI read shows a pending state: the control hint "Checking whether the skill is under
  control…", the viewer's own Loading state for the SKILL.md.
- More dialog: Radix Dialog + `ModalScrollBody` (CLAUDE.md rule 24).
- Archived assistants: the page refuses them like every `:leadId` org route (`requireChartLead`,
  403). Their page (history, restore) belongs to 14A's archived list.

## Out of Scope

Edit dialogs, control Fix, stage/status changes (9B); Approve/Decline/Discuss items (14D, 6); Fold
(10); editing learning lines (14C); a watched-projects field (LW 3, not merged); paging the
finished list.

## Affected Boundaries

| Producer (writes) | Consumer (reads) | Format |
|---|---|---|
| Leadwright CLI `skill show` / `skill control-status` (stdout JSON, exit code) | `routes/org-assistant.ts` via `core/leadwright-cli-client.ts` | CLI contract v1 JSON |
| Leadwright (`leadwright.json` `outputs`) | `core/leadwright-state-outputs.ts` via `core/leadwright-state-reader.ts` | JSON, vendored schema |
| `routes/org-assistant.ts` (`types/org-assistant.ts`) | `client/src/lib/assistantApi.ts` | HTTP JSON, mirrored types |

## Confidence Calibration

Filled at Step 3.8 (see the run's ADR drop for the probes).

## Verification (medium+)

F0.5: Vitest route tests drive the real `/api/org/leads/:leadId/{page,skill,control-status}` handlers over a temp leadsRoot with
the real B2 client and a scripted spawn; a component test drives the page end to end in jsdom. No
live Leadwright CLI and no real `~/.claude/leads` are touched.
