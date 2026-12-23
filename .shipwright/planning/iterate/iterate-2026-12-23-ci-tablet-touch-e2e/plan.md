Goal: The touch tablet browser tests run on every pull request inside the required browser gate.
Reason: Operator's yes on 23 December 2026; until now the tablet project ran on a developer machine only and CI could not run a chat spec.
Reference: .github/scripts/e2e-stack.sh
AC item: {"confirmed": false, "decided_by": "code", "files": [".github/"], "kind": "add", "new_text": "Given a pull request, when one of the browser tests for touch tablets fails, then the browser check that every pull request must pass is red and the pull request cannot be merged.", "owner_fr": "FR-01.38"}
AC decisions: [{"ac": "FR-01.38.new", "mode": "auto", "answer": "auto", "kind": "add", "answered_via": "none", "decided_by": "code", "confirmed": false}]
