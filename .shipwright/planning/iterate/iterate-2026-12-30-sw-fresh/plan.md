Goal: A 2.0 board is filled when first opened and at most two reads behind.
Reason: sw status now takes under 20 seconds, so a 60 second pause and a cold first open are the larger delays.
Reference: iterate-2026-12-30-sw-fresh
AC item: {"confirmed": false, "decided_by": "code", "files": ["server/src/core/sw-prime.ts", "server/src/core/sw-status-reader.ts"], "kind": "add", "new_text": "Given a project set to Shipwright 2.0, when the server starts or the project is saved as 2.0, then its status is read before anyone opens its board; while someone looks at the board, the next read starts after a pause of at least 10 seconds and at least as long as the last read took.", "owner_fr": "FR-01.01"}
AC decisions: [{"ac": "FR-01.01.new", "mode": "auto", "answer": "auto", "kind": "add", "answered_via": "none", "decided_by": "code", "confirmed": false}]
