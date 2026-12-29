Goal: Triage lists the findings of 2.0 projects, read only.
Reason: 2.0 keeps findings in its status export.
Reference: iterate-2026-12-29-sw-triage
AC item: {"confirmed": false, "decided_by": "code", "files": ["server/src/core/sw-triage.ts", "server/src/routes/triage-sw-gate.ts"], "kind": "add", "new_text": "Given a project set to Shipwright 2.0, when Triage is shown, then its open findings from the status export appear as rows (unreadable records as such, parked ones as parked), severity, kind, domain and complexity stay empty, and promote, park, dismiss and edit are disabled.", "owner_fr": "FR-01.30"}
AC decisions: [{"ac": "FR-01.30.new", "mode": "auto", "answer": "auto", "kind": "add", "answered_via": "none", "decided_by": "code", "confirmed": false}]
