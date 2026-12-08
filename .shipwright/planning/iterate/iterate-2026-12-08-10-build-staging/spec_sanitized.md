# Sub-Iterate 10: a failed build gate leaves the served client untouched

Complexity: medium. Requirement FR-01.38 (fold).

The first-load budget and the hash check run after `vite build` has already
rewritten `client/dist`. Build into a staging directory and swap it in only
after the gates pass (mind open file handles on Windows), and correct the
message of `scripts/start-server-production.*`. No UI change.

## Acceptance Criteria

- Given a build that fails a gate, Then `client/dist` is unchanged and the script says so truthfully.
- Given a passing build, Then `client/dist` holds exactly the new files, on Windows with the old server running.
