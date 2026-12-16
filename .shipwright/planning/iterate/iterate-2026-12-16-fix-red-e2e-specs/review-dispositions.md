# Review dispositions: iterate-2026-12-16-fix-red-e2e-specs

## Doubt review: terminal autofocus in 117b

Accepted. The embedded terminal may take focus after it connects (existing behaviour, `useTerminalShellEffects`, iterate-2026-05-23; spec 88-terminal-tab-autofocus.spec.ts is green on the head, 2 passed). 117b most likely turned red through the focus work of #747. The test now waits for the terminal connection (`data-ws-ready`) before it moves focus to the tree row and presses `t`. No product bug found.

## Code review lows (pin 50b1b77a4), non-blocking

- Narrow timing gap after `data-ws-ready` in 117b: the terminal's auto-focus is scheduled in the same render and could in theory land after the test's `.focus()`. The test cannot pass vacuously: if the timer wins, `t` goes into xterm and the `aria-pressed="true"` assertion on `terminal-maximize` fails loudly. 117b ran 8 times green (24 of 24).
- Record wording: lines about 117b now say the test waits for the terminal connection (`data-ws-ready`), not for focus.

## Hardenings applied (test-only)

- 117b: wait for the terminal connection (`data-ws-ready`), then move focus and press `t`.
- desktop-control-proof: the dark dialog track is expected only for `dialog-seg-track` inside a `[role=dialog]`.
- 120-pwa: the sheet geometry is read after the sheet stopped moving; the touch-target check is a plain assertion again.
- mobile-taskdetail-polish: the test title still says 4px; it is bound to a misfit scope, so it stays and the inline comment explains the 8px touch gap.
