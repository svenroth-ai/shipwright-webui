# Mini-plan (written after the build, as built) - iterate-2026-12-16-settings-nav-polish

Premise: on a tablet or desktop Settings should look like the phone (list of sections, then the chosen card), with the list as a side navigation (FR-01.38 change), plus three leftovers of the mobile-app-polish closing comparison (items 1, 2, 5).

1. Settings: SettingsSideNav (links to /settings/<id>, aria-current) beside one card; the other cards stay mounted but hidden so typed input survives a rotation. Phone unchanged.
2. Observation sources panel: use org-row padding and the shared ax-btn2 button (btn-secondary has no CSS).
3. Filter pills (Inbox .inbox-filter-chip, Triage .triage-tile): one light look at every width, chosen pill dark, inset ring on the photo, focus drawn inside.
4. Task Detail at tablet width in the four-tab layout: header sub-row shows Grade/Tests/Serves, project chip and Shiplog; PhoneInfoHead hides them at non-compact width.
5. Tests: vitest for each, 12 E2E specs repointed to /settings/<id>, spec 117 rewritten, new spec 126.

Alternative considered: keep all cards on one page with an anchor list (rejected: the phone and the prototype show one card at a time).
Risks: visual baselines of the Settings route change (Linux regeneration after push); /settings/<unknown> shows the first card on a wide screen.
