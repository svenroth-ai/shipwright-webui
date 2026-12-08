# Mini-plan: Settings, Diagnostics, More

1. Settings page: a section registry (id, name, icon) in desktop order. At compact width
   the page shows a destination list; `settings/:section` (new client route, same page
   component) shows one card; wider screens render every card as before, whatever the
   address. Back arrow in the shared title bar (new optional `back` prop): history step
   when the screen was opened from its parent, otherwise replace with the parent.
2. One shared list component for the More page and the Settings list (existing list
   classes). List rows carry a one-line summary read through the cards' own queries.
3. Controls below help on the phone: the few cards where the control precedes its help
   (mail fields and actions, terminal GPU tick box, Codex limitation note, profile name
   rule) change DOM order at compact width with stable keys; rows that put a control
   beside text (profiles, per-project actions, password) stack by CSS.
4. Task states: rows with hairlines edge to edge inside the card at every width; on the
   phone the name field takes the first line.
5. Diagnostics: definition-list rows with hairlines; value right-aligned on the phone.
   More: brand band with versions from the existing diagnostics query, group captions,
   warning mark when the CLI is too old.
6. Root route: errorElement = existing error screen.
7. Tests: unit tests per behaviour; one Playwright spec at 390 touch, 820 touch and 1440 mouse.

Risks: DOM reorder must not remount fields (keyed); the desktop baselines of Settings and
Diagnostics change (hairline rows); nothing else may change.

Alternative considered: keep one DOM order and reorder with CSS `order`, rejected because
reading and focus order would then differ from what is seen.
