Goal: Saving from the rich-text markdown editor keeps every unchanged block byte-for-byte
Reason: The serializer rewrote untouched parts, so the real edit drowned in the pre-save diff
Reference: .shipwright/planning/iterate/2026-12-07-markdown-save-fidelity-miniplan.md
Catalog gap: FR-01.35
AC item: {"confirmed": false, "decided_by": "code", "files": ["client/src/lib/markdownBlockPreserve.ts"], "kind": "add", "new_text": "Saving a markdown file from the rich-text editor writes every part the user did not change exactly as it was in the file, and saving without a change alters nothing.", "owner_fr": "FR-01.35"}
AC decisions: [{"ac": "FR-01.35.new", "mode": "auto", "answer": "auto", "kind": "add", "answered_via": "none", "decided_by": "code", "confirmed": false}]
