Goal: Re-vendor the Leadwright contract files from its latest main and record that revision; keep the state reader accepting old assistant records that still carry allowed_tools
Reason: PR 724 hand-edited the vendored CLI contract; Leadwright now publishes mcpConfigPath itself and removed allowed_tools from its closed assistant schema, which would make older state files unreadable
Reference: PR 724
Affected ACs: FR-01.71.AC02
AC item: {"ac": "FR-01.71.AC02", "confirmed": false, "decided_by": "code", "files": ["server/src/core/leadwright-state-reader.ts", "server/src/types/leadwright-vendor-revision.ts", "server/src/vendor/leadwright/beat-output.schema.json", "server/src/vendor/leadwright/beat-step.schema.json", "server/src/vendor/leadwright/leadwright-cli-contract.json", "server/src/vendor/leadwright/leadwright-state.schema.json", "server/src/vendor/leadwright/preflight-input.schema.json"], "kind": "unchanged"}
AC decisions: [{"ac": "FR-01.71.AC02", "mode": "auto", "answer": "auto", "kind": "unchanged", "answered_via": "none", "decided_by": "code", "confirmed": false}]
