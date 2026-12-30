Goal: Board cards and the task page of a Shipwright 2.0 change use the short name, last activity, running state and pull request link the status export now carries.
Reason: The export carries these fields since 30 December 2026; the WebUI showed the change id and guessed the running state.
Reference: iterate-2026-12-30-sw-export-fields
AC item: {"confirmed": false, "decided_by": "code", "files": ["server/src/core/sw-board.ts", "server/src/core/sw-mission.ts"], "kind": "add", "new_text": "Given a project set to Shipwright 2.0, when a change is shown on the board or its task page, then its short name, last activity, running state and pull request link are those Shipwright 2.0 reports, each where 1.0 shows it, and a change that no run works on does not appear as running", "owner_fr": "FR-01.01"}
AC decisions: [{"ac": "FR-01.01.new", "mode": "auto", "answer": "auto", "kind": "add", "answered_via": "none", "decided_by": "code", "confirmed": false}]
