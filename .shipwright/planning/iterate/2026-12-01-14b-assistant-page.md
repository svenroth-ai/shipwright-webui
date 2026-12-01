# Iterate Spec: 14b-assistant-page

Run-ID: iterate-2026-12-01-14b-assistant-page · Campaign: assistant-sessions, unit WU 14B ·
Status: implemented · Complexity: medium (floor) · Branch: iterate/campaign-14B-assistant-page (serial, off origin/main ae407786f)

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

1. [x] Given an assistant that has finished twelve outputs, when the operator opens that assistant's page,
   then the page lists the five newest under What it finished, and More opens a dialog that lists all twelve.
2. [x] Given the assistant page, when the operator clicks the skill name in the header, then the skill's
   instructions open read-only in the existing document viewer, with a loading state while Leadwright reads it.
3. [x] Given an assistant whose skill is not under control, when its page loads, then the hint Better put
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

Probes drove the real routes with B2's real client against an archive of Leadwright `origin/main`
(`bin/leadwright.mjs`) in a temp leads root (config discovered as in production):

1. Round trip: page 200; `skill show` 200 with the SKILL.md text; `control-status` 200
   (`underControl: false`) with a real shipwright-skill-check checkout; without `skillCheckRoot`,
   502 with reason `skill-check-root-unset`, host path only in the server log. No finding.
2. Damaged `outputs` (`ref` a number): the page stays 200, assistants intact, only the JSON path
   reaches the browser. **Finding:** the CLI refuses the whole state as `invalid_state`, shown as a
   bare code. Fixed: plain words.
3. Skill without a SKILL.md: `skill` 404 (viewer's not-found), `control-status` 404 reason
   `skill-not-found`. **Finding:** shown as a bare code. Fixed: plain words.
4. File change between reads (mtime cache refresh 3 -> 4 finished), three parallel control reads
   (all 200, identical), archived assistant (403 before any CLI call). No finding.
5. Client fetchers fed by the real routes end to end (page, skill, control; missing skill). No
   finding.

Two consecutive no-finding probes (4, 5): asymptote reached. Not probed: a Leadwright busy (exit 8)
refusal under a real concurrent write (mapped by B2's tested table), and a SKILL.md over 128 KiB
(Leadwright's own cap; reason mapped and unit-tested).

## Self-Review

1. Spec Compliance: pass — all three ACs implemented and tested; placeholders for 9B/10/14D.
2. Error Handling: pass — every CLI outcome mapped; wrong command/id reply is 502; damaged outputs
   empty one section only.
3. Security Basics: pass — chart-membership gate before any spawn; no host path, `lines` or CLI
   free text reaches the browser; `reason` only as a slug.
4. Test Quality: pass — route tests with the real B2 client over a scripted spawn, jsdom page
   tests, schema-sync drift guard (falsified once), Playwright smoke on the isolated stack.
5. Performance Basics: pass — skill text only on click; control re-read on open, not on focus.
6. Naming & Structure: pass — own route file, outputs slice in its own module, no file over 300.
7. Affected Boundaries: pass — real CLI round trip (probes above), reader <-> page mirrored types.

## Review Findings

| Pass | Finding | Disposition |
|---|---|---|
| opus plan review | refusal text and `lines` could leak host paths | accepted-and-fixed: code + slug reason only |
| opus plan review | `/api/org/assistants/:id` collides with later collections | accepted-and-fixed: `/api/org/leads/:leadId/*` |
| opus plan review | unbounded finished payload; query-key factories | accepted for v1 (paging -> 14D note); `assistantKeys` added |
| external plan (openai) | contract not named; gate before CLI; distinct failure state | accepted-and-fixed |
| external code (openai) | control status cached 5 min could show a stale hint | accepted-and-fixed: re-read on every open |
| external code (openai) | More dialog lost focus on close | accepted-and-fixed: More is the Radix trigger |
| code review (opus) | stale test title; path rationale; validator text to UI | accepted-and-fixed |
| code review (opus) | disabled placeholders not focusable | carried to 9B |
| doubt (opus) | reader's outputs leaked into the setup pre-flight input/digest | accepted-and-fixed: pre-flight gets schemaVersion + assistants |
| doubt (opus) | unknown classified by status; reason unchecked | accepted-and-fixed |

## Verification (medium+)

F0.5: Vitest route tests drive the real `/api/org/leads/:leadId/{page,skill,control-status}` handlers over a temp leadsRoot with
the real B2 client and a scripted spawn; a component test drives the page end to end in jsdom. No
live Leadwright CLI and no real `~/.claude/leads` are touched.
