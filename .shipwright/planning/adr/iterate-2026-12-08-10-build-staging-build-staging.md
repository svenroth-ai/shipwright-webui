# A failed build gate leaves the served client untouched

Run `iterate-2026-12-08-10-build-staging`, campaign `mobile-app`, unit 10, FR-01.38.

## Decision

`vite build` writes to `<outDir>.staging-<pid>`. The existing gates judge that
folder. Only a completely written, passing build is moved into the served
folder (`client/build/promote.mjs`), file by file: new files, changed files,
start page (br, gzip, plain), then deletion of what is gone. The folder itself
is never renamed.

Measured on Windows (Node 24): renaming a folder with an open file inside and
renaming onto an open file both fail with EPERM; renaming an open file away and
deleting it work.

## Behaviour at the edges

- A failure before the start page is switched is undone and fails the build.
- A process that dies at any step leaves a start page whose files all exist
  (checked after each of 546 steps on two real builds, six real process kills).
- An old file under a foreign lock stays, with a warning and without the
  `.delivery.json` marker; the build succeeds, because the new client is served.
- A failed build now leaves the previous `dist` with its valid marker, so local
  packaging would reuse the previous client. The marker vouches for the
  folder's content, not for how recent it is. CI builds from a clean checkout.
- A process killed between the two renames of the move-aside path leaves one
  fixed-name public file missing until the next build.
- A page load that spans the switch can miss an old chunk, as before.
- The switch runs under a lock next to the served folder (`client/build/lock.mjs`,
  one file per process). A file is stale when its process is gone or it was not
  touched for 10 minutes (Windows reuses PIDs; a holder touches its file every
  30 s). No new dependency. A build that waits 120 s fails with the folder
  unchanged and says which file to delete if no other build is running.
- If the undo of a failed switch fails too, the marker is not restored, and the new
  files stay while a start page naming them could not be taken back.

## Architecture Review

External (glm, openai): both `approve`, both preferring a folder rename swap.
Not taken: the folder rename fails on Windows while any file inside is open,
and a death between the two renames leaves no client.

## Internal Architecture Review

Ran: yes (architecture-internal-reviewer, opus). Verdict approve, file-by-file
promotion. Its four points (promote inside the plugin, empty staging first,
truthful partial outcome, gitignore) are in the code.

## Internal Plan Review

Ran: yes (opus-plan-reviewer, opus).

| Finding | Disposition |
|---|---|
| Promote error lacked the `[delivery]` tag | accepted-and-fixed |
| Marker could certify a half-promoted folder | accepted-and-fixed |
| Stale compressed variant keeps old content | accepted-and-fixed |
| Shared staging folder across builds | accepted-and-fixed (per process) |
| Staging not in the Semgrep ignore file | rejected: gitignored, never in a CI checkout, the ignore file is pinned |
| Keep one older generation of assets | rejected: optional, same behaviour as before |
| Incomplete staging after a failed switch | accepted-and-fixed |

## External-Plan-Review-Findings

| Finding | Disposition |
|---|---|
| Success despite stale or wrong files | partly fixed: replacements are undoable and fail the build; only deletion of unused files warns |
| Three switch points for the start page | rejected: old and new assets both exist during the switch |
| Parallel builds share staging | accepted-and-fixed |
| Test the invariant at every step | accepted-and-fixed |
| Leftover dot files | rejected: pruned, and the server refuses dot paths |
| Old assets and a service worker | rejected: none exists yet; note for the PWA unit |
| Antivirus locks | accepted: retries, then a failed build with an unchanged folder |

## External-Code-Review-Findings

| Finding | Disposition |
|---|---|
| Build succeeds with an undeletable old file | rejected: failing would claim "unchanged" while the new client is served |
| Move-aside gap for fixed-name public files | rejected: microseconds, only while the file is open |
| Concurrent builds publish unchecked files | accepted-and-fixed |
| Page load spanning the switch | rejected: as before |
| Prefix match on `index.html` | accepted-and-fixed |
| Marker absence during the switch, test timing, Node version | rejected: intended, retries cover it, engines already require 20.12 |

## Review fix round 1 (code and doubt review of PR #711)

| Finding | Disposition |
|---|---|
| Failed undo can leave a broken folder with a valid old marker | accepted-and-fixed |
| Two builds switching at once delete each other's assets | accepted-and-fixed (lock) |
| Emptied folders removed without retry; failure skipped marker and cleanup | accepted-and-fixed |
| `..cache` read as outside the project | accepted-and-fixed |
| End-to-end test did not assert exactly the new files | accepted-and-fixed |
| Side files collect when pruning is off | accepted-and-fixed |

## Review fix round 2

| Finding | Disposition |
|---|---|
| A killed build's lock blocks later builds once its PID is reused | accepted-and-fixed (age rule plus heartbeat) |
| Without pruning, side files were deleted at any depth | accepted-and-fixed (only copies of files this build writes) |

## Self-Review

All 8 items pass (`self-review-payload.json`).

## Confidence Calibration

Probes: Windows rename and delete semantics; real builds against a throwaway
server on a free port (gate fail, pass with stalled downloads, clean-build
comparison, foreign lock, death at every step). The probes before the review
rounds led to design choices; the last full run found nothing. The `.ps1`
failure path was parsed and tested structurally but not executed (execution
policy of the machine); the `.sh` path was executed from a scratch copy with a
failing stub build.
