Goal: Background services follow the project Shipwright version.
Reason: A 2.0 project must not be read or written by 1.0 services.
Reference: iterate-2026-12-29-sw-services
AC item: {"confirmed": false, "decided_by": "code", "files": ["server/src/external/compliance/routes.ts", "server/src/external/run-config/routes.ts", "server/src/index.ts", "server/src/routes/triage-sw-gate.ts"], "kind": "add", "new_text": "Given a project set to Shipwright 2.0, when the server serves it, then no Shipwright 1.0 run config, phase, compliance, campaign record or triage file of that project is read or written and no 1.0 completion check runs for its Codex tasks; each view shows its existing empty state; a 1.0 project is unchanged.", "owner_fr": "FR-01.01"}
AC decisions: [{"ac": "FR-01.01.new", "mode": "auto", "answer": "auto", "kind": "add", "answered_via": "none", "decided_by": "code", "confirmed": false}]
