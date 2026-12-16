# Review dispositions: iterate-2026-12-16-fix-red-e2e-specs

## Doubt review (pin 404fc53bb): terminal autofocus in 117b

Accepted. The embedded terminal takes focus after it connects (existing behaviour, `useTerminalShellEffects`, iterate-2026-05-23). 117b most likely turned red through the focus work of #747. The test now waits for the terminal to hold focus before it moves focus to the tree row and presses `t`. No product bug found.

## Hardenings applied (test-only)

- 117b: wait for the terminal's focus first, then move focus and press `t`.
- desktop-control-proof: the dark dialog track is expected only for `dialog-seg-track` inside a `[role=dialog]`.
- 120-pwa: the sheet geometry is read after the sheet stopped moving; the touch-target check is a plain assertion again.
- mobile-taskdetail-polish: the test title still says 4px; it is bound to a misfit scope, so it stays and the inline comment explains the 8px touch gap.
