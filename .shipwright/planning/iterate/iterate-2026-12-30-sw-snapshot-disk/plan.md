Goal: Keep the last good Shipwright 2.0 status per project on disk and serve it at once after a server start
Reason: The first open of a 2.0 board stays empty for about 20 seconds after every server start
Reference: iterate-2026-12-30-sw-snapshot-disk
AC item: {"confirmed": false, "decided_by": "code", "files": ["server/src/core/sw-board.ts", "server/src/core/sw-status-reader.ts", "server/src/core/sw-status-store.ts"], "kind": "add", "new_text": "Given a project set to Shipwright 2.0 whose status was read before, when the server has just restarted, then the Task Board, Inbox and Triage show that last status at once while a new read runs in the background, and a kept status that cannot be read is ignored without an error.", "owner_fr": "FR-01.01"}
AC decisions: [{"ac": "FR-01.01.new", "mode": "auto", "answer": "auto", "kind": "add", "answered_via": "none", "decided_by": "code", "confirmed": false}]
