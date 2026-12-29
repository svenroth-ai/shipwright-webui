Goal: The Ship's Log Documents panel of a 2.0 project lists and opens the documents of the sw catalogue, read only.
Reason: The WebUI reads no 2.0 file itself; 1.0 files left in the folder are stale.
Reference: iterate-2026-12-29-sw-log
AC item: {"confirmed": false, "decided_by": "code", "files": ["server/src/core/sw-documents.ts"], "kind": "add", "new_text": "Given a project set to Shipwright 2.0, when its Ship's Log Documents panel opens, then the existing tabs and lists show the documents Shipwright 2.0 names (requirements, changes, decisions and guidance, compliance), a row opens that document's text read only in the existing viewer, a document Shipwright 2.0 does not name is left out, and a 1.0 project's panel is unchanged.", "owner_fr": "FR-01.59"}
AC decisions: [{"ac": "FR-01.59.new", "mode": "auto", "answer": "auto", "kind": "add", "answered_via": "none", "decided_by": "code", "confirmed": false}]
