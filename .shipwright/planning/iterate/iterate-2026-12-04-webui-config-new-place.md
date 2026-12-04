# Iterate: the Command Center reads a project's Shipwright settings from the new settings folder or the old place

- **Run ID:** iterate-2026-12-04-webui-config-new-place
- **Type:** change (MODIFY)
- **Complexity:** medium
- **Status:** implemented
- **Reference:** root-files campaign (shipwright repo, BRIEF 2026-11-14), release 0.38.0; the failed first migration attempt (draft PR #676)

## Problem

Release 0.38.0 of the Shipwright plugins moves a project's `shipwright_*` settings, baselines and registers from the
project root into `.shipwright/config/` and leaves a pointer stub (`SHIPWRIGHT-POINTER/1`) at the root for the run
config. The Command Center is a second consumer: its server reads the run config, the model config and the project
configs from the root, and its CI scripts and hooks read the bloat baseline and the accepted-risk register from the
root. Migrating this repo as it was turned five CI checks red (draft PR #676), and a migrated project the Command Center
shows would read as "not adopted" with a stub it could even overwrite.

## Goal

1. The server looks at `.shipwright/config/<name>` first and at the root second, for the run config, the model config
   and the project configs, so it shows migrated and not-yet-migrated projects alike (each project migrates on its own).
2. A pointer stub is never parsed as a run config (reads as missing) and never overwritten (autonomy sync).
3. The vendored CI scripts, the pre-commit hook and the bloat workflow read the baseline and the register from the new
   place first; the PR-review sensitive-path list names both moved files so editing them still needs a review.
4. Nothing else changes: no write goes to a new place for a project that has none; `updateAutonomy` still never creates
   the run config.

## Acceptance Criteria (frozen in `ac-record.jsonl`)

- AC1 (add FR-01.03): Given a project whose Shipwright settings have moved to the new settings folder of release 0.38.0, or still sit in the old place, when the Command Center lists the project, shows its pipeline state, reads its model settings or changes its autonomy, then it behaves the same for both, and the small signpost file a moved project leaves in the old place is never read as settings and never overwritten.
  - Assertion: a project with the run config in the new folder and a stub at the root, and one with only the old file:
    `isAdopted`, `discover`, `readRunConfig`, `readModelTierConfig` and `updateAutonomy` give the same answers; a stub
    reads as `missing`; the stub bytes are unchanged after `updateAutonomy`; the sensitive-path decision is `true` for the
    two moved files (unit, WSL F0).

## Spec Impact
- **Classification:** modify
- **ADD:** none (the AC is folded into FR-01.03)
- **MODIFY:** FR-01.03, one AC added
- **REMOVE:** none

## Out of Scope
- Migrating this repo (a second PR, after this one is merged: rebase of the draft PR #676).
- Leadwright; the shipwright repo; moving the derived test results file; client code (it reads none of these files).
- Comments and docs that still name the old root names.
