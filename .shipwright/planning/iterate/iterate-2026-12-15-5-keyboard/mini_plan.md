# Mini-plan: unit 5 keyboard (iterate-2026-12-15-5-keyboard)

Goal: close WCAG 2.1.2 terminal trap, make board/gallery cards one Tab stop, make remaining dropdown menus non-modal with a fence, return focus after dialog close, harden the a11y audit helpers.

Steps (TDD):
1. terminal-exit-key.ts: chord Ctrl+Shift+Period matched on event.code (AltGr safe), wrapped around the existing clipboard key handler via attachCustomKeyEventHandler; TerminalSkipLink button before the terminal moves focus to the next tabbable after it.
2. useReturnFocus hook records the opener during the opening render; FormDialog uses it in onCloseAutoFocus.
3. menuLayer(): persistent region host; every DropdownMenu.Root gets modal={false}, every Portal container={menuLayer()}; source-scan test enforces both.
4. TaskCard / ProjectLogCard: card div loses role=link/tabIndex; the title becomes the real link with a stretched ::after; controls raised above it; dnd-kit keyboard listeners move to the link; sensor codes Space lifts, Enter navigates.
5. e2e: spec 123 split, new spec 124, helpers split (a11y-audit / keyboard-walk / menu-walk), negative test for walkOpenMenu, polling instead of sleeps.
Candidate exit chords checked: Claude Code, Codex, Chrome, Firefox, Safari shortcut lists (Firefox/Safari pages not machine-readable: recorded as unverified).
Rejected alternatives: Ctrl+Shift+M (Firefox responsive design mode), Esc/Tab (belong to the shell), Ctrl+Alt (AltGr on Swiss/German layouts), Ctrl+Shift+Enter (adjacent to Claude Code Ctrl+Enter).
Risks: dnd-kit keyboard drag across columns needs many arrow presses (pre-existing); stretched link relies on z-index raise of inner controls; no server change.
