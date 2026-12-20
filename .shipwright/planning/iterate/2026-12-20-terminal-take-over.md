# Iterate Spec: take over the terminal from a read-only tab

- **Run:** iterate-2026-12-20-terminal-take-over
- **Type:** feature · **Complexity:** small · **Spec impact:** MODIFY FR-01.28 (embedded terminal)
- **Status:** in progress

## Problem

The first browser tab that connects to a task's terminal writes; every later tab or device is read-only until the first one closes. The operator leaves a tab open on the computer and cannot continue on the phone. There is no way to take the terminal over.

## Decision (operator, 20 December 2026)

A button on the read-only notice: "Take over here". One tap makes this tab the writer; the other tab becomes read-only and shows the same button to take it back. No automatic "latest device wins": a background tab that reconnects after standby must never take the terminal away.

The lock itself stays. A terminal has exactly one size; one tab must own typing and sizing, or two devices of different width make the program redraw back and forth.

## Acceptance criteria

1. Given a task's terminal with a writer tab and a read-only tab, when the read-only tab shows its notice, then the notice carries a "Take over here" button.
2. Given the user presses "Take over here", when the server accepts it, then this tab becomes the writer: the notice goes away, typing reaches the terminal, and the terminal takes this tab's size and repaints once.
3. Given a tab was the writer and another tab took over, when that happens, then the former writer becomes read-only without reloading or reconnecting, shows the read-only notice with the button, and its typing no longer reaches the terminal.
4. Given a take over, when it happens, then the terminal session keeps running: nothing is stopped, nothing is typed into it, and no launch command is sent by either tab.
5. Given a tab that is not connected to that task's terminal, or a task whose terminal is replay-only (finished task), when it asks to take over, then nothing changes.
6. Given a tab reconnects (network drop, standby, reload) while another tab writes, when it attaches, then it is read-only as today; it never becomes the writer without the button or the writer leaving.

## Edge cases the tests must pin

- E-1 The writer asks to take over itself: no change, no message storm.
- E-2 Two readers ask almost at once: exactly one writer afterwards, every tab's shown role matches the server's.
- E-3 Bytes the former writer already queued (a large paste being written in chunks) are still delivered in order; nothing new from it is accepted after the switch.
- E-4 The former writer closes right after losing the role: the new writer keeps the role (the promotion-on-detach path must not move it again).
- E-5 Take over does not count as "data written" for the reuse flag (`hadDataWritten`), and auto-launch does not fire on a role gained by take over (DO-NOT #19: a launch command is only sent after an explicit click on a launch control).
- E-6 After the switch the new writer sends its size and one `redraw` (DO-NOT #29: the repaint is a `redraw`, never folded into `resize`).
- E-7 Read-only scroll and selection (mouse reports from a reader) keep working for the demoted tab.
- E-8 Reduced motion: notice and button appear in their final state, nothing is revealed by animation.
- E-9 Phone: the button is at least 44 px high and reachable; the notice does not cover the key bar.

## Constraints

- `pty-manager.ts`, `ws-upgrade-handler.ts`, `useTerminalSocket.ts` and `EmbeddedTerminal.tsx` are at their size ceilings in `.shipwright/config/shipwright_bloat_baseline.json`. New logic lives in new small modules; a touch of those four files is a call or a branch of a few lines, and any line growth needs a baseline bump with a `note` that says why it could not live elsewhere.
- Wire contract: new inbound message `{type:"take-writer"}`, new outbound message `{type:"writer-demoted"}`; the existing `{type:"writer-promoted"}` tells the taker. Mirror types on both sides, no cross-package import.
- The writer slot stays a single field owned by `PtyManager`; the handover is one synchronous step (no await between demote and promote).
- Chat tasks are not affected: the chat has no writer slot.

## Out of scope

Automatic take over, a "request" the writer has to grant, showing who the writer is.

## Confidence Calibration

- **Boundaries touched:** terminal WebSocket contract (one inbound, one outbound message).
- **Empirical probes run:** (filled at the end)
- **Test Completeness Ledger:** (filled at the end)
- **Confidence-pattern check:** (filled at the end)
