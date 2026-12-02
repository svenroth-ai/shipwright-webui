# Edit and remove learnings lines through Leadwright's CLI; the generic file PUT keeps only the shared documents

Run: iterate-2026-12-02-14c-learning-lines (campaign assistant-sessions, WU 14C, AS-11).

## Context
The assistant page could show what an assistant learned but not change a line. Leadwright (contract v1, read from
origin/main 0acb422) now owns `learning edit|remove --line <n> --if-match <hash>`, operator-only, audited as `cli_write`
with the operator as caller, and answering a stale line with exit 4 and the current lines.

## Decision
Two operator routes, `POST /api/org/leads/:id/learnings/{edit,remove}`, beside the fold route on the start router (shared
operator guard and audit sink, body cap 4 KiB, secret on stdin). The 412 forwards Leadwright's `current` through a
projection only; `applied` / `outcomeUnknown` travel as booleans; a success replaces the list from the reply.
The generic `PUT /api/external/org/file` is kept ONLY for the five shared organisation documents (conventions, principal,
AGENTS, decision_log, decisions-proposed). Reason: it is pinned in the external API contract baseline (`org.file_put`), and
the last two documents are also written by Leadwright's daemon, which is why the route takes the same decisions lock.
No assistant file is on its allowlist; `commit-writes.ts` is already gone. `no-leadsroot-file-put.test.ts` scans client and
server and pins the allowlist by behaviour with the real fingerprint.

## Consumed Leadwright CLI contract (v1, 0acb422)
`learning list|edit|remove|fold <id>`; edit and remove take `--line <n> --if-match <16-hex>`; edit reads `{text}` (the new
words only) and the operator secret on stdin; exits 0 ok, 1 failed (`applied`), 2 usage, 3 validation, 4 conflict
(`error.current = {lines, unfolded, listHash}`), 5 denied, 6 not-found, 7 invalid-state, 8 busy. Audit evidence for "the
audit names the operator" is Leadwright's own `cli_write` test at that revision; this repo proves the secret travels on
stdin only and that the request is guarded and audited at the Command Center.

## Architecture Review
Internal (architecture-internal-reviewer, opus): approve; medium note that the brief left out retiring the PUT, answered by
the AC 3 test and this record. External: glm approve, openai approve (no findings).

## External-Plan-Review-Findings
| Finding | Disposition |
|---|---|
| Invalidate the raw learnings key as well as the list (glm, openai) | accepted-and-fixed: exact raw key and reminders invalidated, list set from the reply |
| Enumerate the exit-to-HTTP mapping; applied:false must not offer a re-edit (glm) | accepted-and-fixed: applied/outcomeUnknown forwarded, wording says "may have been saved" |
| Retained PUT boundary must be enforced server-side and inventoried (openai high) | accepted-and-fixed: allowlist pinned by behaviour test with the real fingerprint, callers scanned |
| 412 `current` has no remind; do not clobber reminders (glm, openai) | accepted-and-fixed: reminders come from the list only; reminders query invalidated |
| Cancel in-flight list reads before applying a reply (openai) | accepted-and-fixed: cancelQueries in onMutate |
| Operator attribution needs evidence beyond a scripted spawn (openai) | accepted-with-reason: cites Leadwright's cli_write test; live-gated suite not run by rule |
| Keep this iterate focused, split skill-check lifecycle (openai) | rejected-with-reason: the operator named the 9B carried items for this unit |

## External-Code-Review-Findings
| Finding | Disposition |
|---|---|
| Assistant folder that is itself a junction passes the root check (openai medium) | accepted-and-fixed: outer realPathGuard on the leads root, junction test |
| Removal audit not observed (openai medium) | accepted-with-reason: Leadwright-side evidence cited above |
| Cached rows hidden on a failed refresh (openai low) | rejected-with-reason: the list sheet renders data whenever defined; recorded |
| PUT scan skips tests (openai low) | rejected-with-reason: behaviour test covers the route |
| Stale limiter comment; hold on any outcomeUnknown (glm low) | accepted-and-fixed |
| writeOutcomeUnknown treats a plain Error as nothing written (glm low) | rejected-with-reason: a client bug has no network effect to repeat |

## Known gaps
On Windows an exited CLI's descendants cannot be reached without a Job Object; the skill-check slot frees when our pipes are
released or at the 5 minute hold cap, not when descendants end. Editing words that Leadwright normalises to the same line
leaves the editor open.
