Goal: Retire the old decision log entries that only record finished work (step 4 of the webui agent-docs cleanup), and narrow the gitleaks allowlist added in PR 727.
Reason: decision_log.md is 932,183 bytes and its in-force index 40,175 bytes; records of finished work are not decisions (F3 'What is not a decision'). Same method as shipwright PR 1299.
Run-ID: iterate-2026-12-09-adwra (short id on purpose: longer ids break the F0 unix socket path).

## Scope

1. `scripts/repair_decision_log.py --plan retention-plan.json --apply` (shipwright checkout) cuts the planned entries to stubs marked deprecated. decision_log.md is changed ONLY by that tool. Candidates, classes and evidence: `classification.md`. A doubt review (opus) overrode 17 of 50 candidates; all overrides applied, 33 are retired.
2. `.gitleaks.toml`: the two run-id regexes plus the two stopwords (PR 727) become one regex pinned to the `run_key` line shape of the two run ids. Verified with gitleaks 8.21.2 (the version CI pins) as CI runs it (`gitleaks detect --no-git`): raw config without the entries = 2 findings, narrowed config = no leaks. `[[allowlists]]` with `condition = "AND"` (path + regex) is ignored by 8.21.2 (tested: leaks reappear), so the line shape is the narrowest form that passes.

## Known exception (operator-approved, one-off)

The F11 check `check_iterate_no_direct_decision_log` fails any iterate that touches `decision_log.md`. This iterate touches it by design (the retirement). Sven approved exactly this one-off exception ("Yes"). The check is NOT weakened in code; the exception is recorded here and in the PR body, as in the shipwright agent-docs retirement (PR 1299, A3/A4 precedent).

## Acceptance

- Second apply of the plan is a no-op (0 would change).
- Every entry is still listed in the in-force or the replaced index; status and links valid.
- gitleaks (CI version, CI command) reports no leaks on the committed tree.

AC item: {"confirmed": false, "decided_by": "code", "kind": "exempt"}
