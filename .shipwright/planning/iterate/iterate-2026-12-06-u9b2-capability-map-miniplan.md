# Mini-plan: iterate-2026-12-06-u9b2-capability-map

1. Add the `Capability` column (directly after `Area`) to all fourteen FR tables of `01-adopted/spec.md`; one CAP of `intent.md` per row, chosen by what the requirement does; list the judgement calls.
2. Add `## Scenario paths` (shipwright parser format): each SCN-01..17 names only requirements it really passes through; write SCN-11's unbuilt part below the table.
3. Move the three U9a criteria under FR-01.59 (live owner of folded FR-01.60), not FR-01.43/66 or a new FR-01.81; retag the U9a tests' `@covers` comments.
4. Verify: base-against-head probe with both readers, intent audit group P, F0.

Alternative considered: mint FR-01.81 "Intent view" and own all three there. Rejected: the spec's own rule folds a new view of an existing page into the owning FR.

Risk: a column shifts a positional reader. Covered by the base-against-head probes.
