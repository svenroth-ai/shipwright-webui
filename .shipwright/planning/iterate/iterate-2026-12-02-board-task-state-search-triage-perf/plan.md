Goal: Add a user-maintained Task state, free tags, board search and combined filters to the board; fix the Edit dialog swallowing Space/Enter; make the Triage page load fast.
Reason: GitHub #660 asked for extra board states; the operator chose a separate Task state next to the technical Session state plus tags. The Edit dialog was unusable for multi-word text, and the Triage page blocked on synchronous git calls.
Reference: GitHub issue #660
