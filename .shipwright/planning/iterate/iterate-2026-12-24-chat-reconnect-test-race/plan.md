Goal: The server test for a refusal that arrives after a message started the chat no longer fails by chance on a slow machine.
Reason: Failed once in CI on pull request 835 (release is not a function, line 222) and passed on the rerun; that pull request changed no server code. Fix ordered by the operator on 24 December 2026.
Reference: server/src/chat/chat-reconnect-safety.test.ts
AC item: {"ac": "FR-01.86.AC117", "confirmed": false, "decided_by": "code", "files": ["server/src/chat/chat-reconnect-safety.test.ts"], "kind": "unchanged"}
AC decisions: [{"ac": "FR-01.86.AC117", "mode": "auto", "answer": "auto", "kind": "unchanged", "answered_via": "none", "decided_by": "code", "confirmed": false}]
