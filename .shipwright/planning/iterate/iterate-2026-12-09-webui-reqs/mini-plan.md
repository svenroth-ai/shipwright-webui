# Mini-plan: bring the adopted requirements spec up to date (docs only)

1. Read every requirement row and criterion of `.shipwright/planning/01-adopted/spec.md`; mark keep / rewrite / remove / unsure against code, tests and docs. Rows and criteria an open pull request changes are skipped.
2. Rewrite or remove only with positive evidence (a `path:line` or the replacing change). Never delete text: a removed criterion is struck through with "Superseded <date> by:", a changed one gets "Superseded in part by <run id>". Requirement rows are edited in place. Ids are never removed or reused.
3. Anything that drops or weakens a safety, permission or user-facing promise, or where the code may be the defect, stays unchanged and becomes a question for the operator.
4. Record every verdict in `requirements-audit.md`.
5. No product code, test or intent file changes. Verify with the repository test run and the requirement/capability audit.

Added after plan review:
6. References: no requirement is removed or merged, so the FR-Fold-Map is unchanged; `@covers` tags are per requirement. Tests that read the spec are run; a rewrite that breaks one is reverted to unsure.
7. Open pull requests are checked at the start and again before the final test run; an item newly touched is reverted and marked `skipped (open PR)`.
8. An item a reviewer disputes is reverted to unsure with both views, unless three voices agree it only matches today's code or retires an impossible situation.
