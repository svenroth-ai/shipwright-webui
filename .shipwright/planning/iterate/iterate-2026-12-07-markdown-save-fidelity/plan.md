Goal: Saving from the rich-text markdown editor keeps every unchanged block byte-for-byte
Reason: The serializer rewrote untouched parts, so the real edit drowned in the pre-save diff
Reference: .shipwright/planning/iterate/2026-12-07-markdown-save-fidelity-miniplan.md
Catalog gap: FR-01.35
AC item: {"confirmed": false, "decided_by": "code", "files": ["client/src/lib/markdownBlockPreserve.ts"], "kind": "add", "new_text": "Given a markdown file is open in the rich-text editor, when the user saves it, then parts they did not change are written exactly as they were in the file, any part the editor cannot safely keep that way is shown as changed in the pre-save diff, and saving without a change alters nothing.", "owner_fr": "FR-01.35"}
AC decisions: [{"ac": "FR-01.35.new", "mode": "auto", "answer": "auto", "kind": "add", "answered_via": "none", "decided_by": "code", "confirmed": false}]
