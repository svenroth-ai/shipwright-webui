# Mini-plan: U9b1 webui intent.md

1. Create `.shipwright/planning/intent.md` through the canonical writer (`intent_write.py draft`) from the content the operator accepted: 5 intent statements, 4 non-goals, 8 capabilities, 17 key scenarios.
2. Every element is tagged `assumption`. The agent never sets `confirmed`; the operator confirms through the recorded dialog after the branch is pushed, and the hook writes the records.
3. No FR links and no scenario-path table in this file: links live in the requirement spec, which a later unit (after a parallel campaign ends) edits.
4. Verify: parser plus JSON schema, element-by-element text identity against the accepted source, advisory intent-coherence audit.
5. No product code, no test changes. Spec impact: none.