# Mini-plan - iterate-2026-12-04-webui-config-new-place

## Files
- new `server/src/core/shipwright-config-path.ts` - `configPaths`, `resolveConfigPath`, `hasConfig`, `isPointerStub`,
  `pickConfigPath` (async twin for the reader's injected stat and backoff).
- edit `server/src/core/run-config-reader.ts` (cap 431, net zero) - picks the path, a stub reads as `missing`.
- edit `server/src/core/project-manager.ts` (cap 420) - `isAdopted`, `discover`, `hasPreviewCapability`, `updateAutonomy`.
- edit `server/src/core/model-tier-config-reader.ts`, `mission-context/slice3-sources.ts` (watches both places).
- edit `scripts/ci/accepted_risks.py` (cap 310, vendored, now marked ADAPTED, hash re-pinned in the vendor manifest),
  `scripts/hooks/anti_ratchet_check.py`, `scripts/hooks/pre-commit`, `.github/workflows/bloat-check.yml`.
- edit `.github/workflows/pr-review-run.yml` + `scripts/ci/pr_reviewer/system` - the two moved files join the sensitive paths.
- tests: new layout tests for the server pieces, `test_config_new_place.py`, new cases in `test_pr_review_stage2_decide.py`;
  test helpers and the bootstrapper test read either place.
- spec FR-01.03 (one AC), ADR drop, changelog drop.

## Decisions
- Dual read, new place first, root second: a project is migrated on its own, and the Command Center shows many.
- The root stub is skipped, not parsed, and never written.
- Transient fault on the new place keeps the NEW path (serves last-good) instead of falling to a stub at the root.
- Sensitive paths are flat alternation entries (a sync test splits the list on `|`).
- The stub marker is version-free (`SHIPWRIGHT-POINTER/`): a future stub format is a signpost too; the framework's
  resolver would stop on it, the webui reads it as missing and never writes it.
- A symlink at `.shipwright`, at the config folder or at the file is REFUSED, never followed: the two python readers and the
  pre-commit hook and bloat workflow fail closed (a link could swap in an unreviewed baseline or register), and the only
  server-side writer (`updateAutonomy`) skips the write. A dangling link at the new place counts as absent in the server.
- The sensitive-path list also carries the exact entries `.shipwright/config` and `.shipwright` (a symlink there would shadow
  both moved files without naming them).
- One last-good cache key covers both places of one config (`logicalConfigKey`), so a project that migrates keeps its
  last-good entry; the reader may serve the pre-migration content for up to the cache TTL.
- A project with only the root signpost (half-finished migration, no file at the new place) counts as adopted
  (`isAdopted`/`discover`: it did adopt Shipwright) while its run config reads `missing`; `updateAutonomy` changes only
  `projects.json` for it. Surfacing "migration incomplete" in the UI is a follow-up.
- Accepted, not fixed: the migration landing between probe and read (one poll reads `missing`), double probe latency on a
  lasting EBUSY, the path/write race in `updateAutonomy`, EACCES read as transient on POSIX, both-copies drift (the framework
  fails closed; the webui readers prefer the new place), a refresh of the vendored `accepted_risks.py` from canonical must
  keep the `register_path` adaptation (guard: `scripts/ci/tests/test_config_new_place.py`).
- Follow-ups: a `hasPreviewCapability` layout test, a cross-repo layout fixture, an incomplete-migration diagnostic.
