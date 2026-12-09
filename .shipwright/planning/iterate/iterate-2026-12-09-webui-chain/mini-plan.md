# Mini-plan: the chain from requirement to test (audit plus tag and name clean-up)

1. Read every test statically (tags, skips, imports) and every live acceptance criterion; judge per criterion which test asserts it. Mostly by title; bodies and source where doubtful.
2. Give each test one class (orphan, bound, gate_or_hook, uncertain, module_anchored, candidate). Remove only under the unit's removal rule; when in doubt keep.
3. Clean up tags, requirement ids in test names and comments. No assertion, product code, requirement or intent file changes. Skip files an open pull request changes.
4. Record everything in `test-chain.md`, including limits of the method; splits of broad requirements are proposals only.
5. Verify with the repository test run and the traceability collector (unbound tags before and after).
