# Iterate: make the always-loaded doc size ceiling blocking (agent-docs, step 5 of 5 for webui)

Run-ID: `iterate-2026-12-09-agent-docs-webui-ceiling-blocking` · Type: change · Complexity: small · Spec Impact: NONE

## Goal

Shipwright reports each always-loaded doc against a fixed byte ceiling (`agent_doc_ceiling`, 80000 bytes) and by default only
reports. A project turns the ceiling blocking with `agent_doc_ceiling.blocking: true` in
`.shipwright/config/shipwright_iterate_config.json`. The three earlier steps (conventions.md PR 726, architecture.md PR 727,
drop kinds PR 728) brought every doc under the ceiling; this step turns the switch on so it stays that way.

## Change

1. `.shipwright/config/shipwright_iterate_config.json`: add the top-level key `"agent_doc_ceiling": {"blocking": true}`
   (after `external_code_review`; every other key, the key order and the CRLF working-copy line endings are kept).
2. `server/src/test/agent-doc-ceiling.test.ts`: a CI guard in the same place as `decision-drops-kind.test.ts`. It asserts the switch is
   on and that the four docs that live in this repository fit 80000 bytes. The constitution (fifth doc) ships with Shipwright
   and is measured by the checker, not by this test.

Not touched: `decision_log*.md`, `bullets/`, `routing/`, `architecture.md`, `conventions.md`, `.gitleaks.toml`.

## Measurement (`check_agent_doc_ceiling.py --project-root <worktree> --blocking`, working-copy bytes, CRLF counts 2)

Before the edit (flag forced blocking, exit 0):

| Doc | Bytes | Ceiling | Exceeds |
|---|---|---|---|
| `.shipwright/agent_docs/conventions.md` | 64703 | 80000 | no |
| `.shipwright/agent_docs/architecture.md` | 72293 | 80000 | no |
| `.shipwright/agent_docs/decision_log_index.md` | 40634 | 80000 | no |
| `{shared_root}/constitution.md` | 16778 | 80000 | no |
| `CLAUDE.md` | 24491 | 80000 | no |

After the edit (no flag; `blocking_source: shipwright_iterate_config.json`, exit 0): identical sizes, `any_exceeds: false`,
`any_unmeasurable: false`, `blocking: true`.

## Acceptance

- The checker without any flag runs in blocking mode and exits 0 (source: the project config).
- A doc past 80000 bytes makes the checker exit 1 (covered by Shipwright's own checker tests, not repeated here).
- The new guard test passes and fails if the config switch is removed or a repository doc grows past the ceiling.

## Affected Boundaries

`shipwright_iterate_config.json` is read by the shared checker (`resolve_blocking`, utf-8-sig JSON). Round trip probed with the real
checker: the file written here is read back and the checker reports `blocking_source: shipwright_iterate_config.json`.

## Confidence Calibration

- **Boundaries touched:** `shipwright_iterate_config.json` (producer: this edit; consumer: `check_agent_doc_ceiling.py`).
- **Empirical probes run:** real checker run before and after the edit (above); the after run proves the config is parsed and honoured.
- **Test Completeness Ledger:** switch on (tested: checker run + guard test); docs fit (tested: checker + guard test).
- **Confidence-pattern check:** small change, one boundary, probed with the real consumer.
