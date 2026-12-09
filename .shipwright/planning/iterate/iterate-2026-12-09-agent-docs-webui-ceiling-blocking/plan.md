Goal: Turn the always-loaded agent doc size ceiling to blocking in this project and guard it in CI
Reason: All five docs are under the 80000-byte ceiling after the conventions, architecture and drop-kinds steps; blocking keeps them there
Reference: .shipwright/planning/iterate/2026-12-09-agent-docs-webui-ceiling-blocking.md
AC item: {"ac": "FR-01.01.AC01", "confirmed": false, "decided_by": "code", "files": ["server/src/test/agent-doc-ceiling.test.ts"], "kind": "unchanged"}
AC decisions: [{"ac": "FR-01.01.AC01", "mode": "auto", "answer": "auto", "kind": "unchanged", "answered_via": "none", "decided_by": "code", "confirmed": false}]
