Goal: The WebUI triage reader carries the fix reference of a card closed as fixed, and the local CLI interleave test passes.
Reason: The shared triage tool (shipwright PR 1249) added a fixRef field; the TypeScript mirror lacks it, and the test reads a list that hides closed cards since PR 665.
Reference: shipwright#1249
AC item: {"confirmed": false, "decided_by": "code", "files": ["client/src/lib/triageApi.ts", "server/src/core/triage-store.ts", "server/src/types/triage.ts"], "kind": "add", "new_text": "A triage entry that was closed because its fix shipped keeps the reference to that fix when the Command Center reads it, and loses the reference once the entry gets another status.", "owner_fr": "FR-01.30"}
AC decisions: [{"ac": "FR-01.30.new", "mode": "auto", "answer": "auto", "kind": "add", "answered_via": "none", "decided_by": "code", "confirmed": false}]
