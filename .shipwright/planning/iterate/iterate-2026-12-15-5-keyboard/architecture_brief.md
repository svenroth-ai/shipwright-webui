# Architecture Brief: keyboard access for the web UI (terminal exit, menus, cards)

## The problem
Keyboard-only users cannot leave the embedded terminal with Tab (it forwards Tab to the shell), board cards are two Tab stops with interactive children nested inside a role=link container, modal dropdown menus hide the rest of the page from assistive tech, and a dialog does not return focus to its opener.

## What already exists here
- A global keyboard-shortcut map that already ignores keys typed inside menus and text fields.
- A terminal component with a custom key handler for clipboard chords.
- Radix dropdown menus (some modal, some already non-modal) and Radix dialogs.
- dnd-kit drag and drop on board cards with a keyboard sensor.

## What newly, permanently exists
A small set of client-only helpers: one exit chord for the terminal plus a skip link in front of it, one persistent page-level layer that hosts open menus, one hook that returns focus to a dialog opener, and a stretched-link pattern where the card title is the single link. No server route, no API field, no new dependency.

## Options on the table
- **A:** Skip link plus one chord (Ctrl+Shift+.) to leave the terminal; non-modal menus hosted in a named page layer; title-as-stretched-link cards; focus-return hook for dialogs.
- **B:** Make Escape (twice) or Tab-based escape sequences leave the terminal; keep menus modal and silence the audit findings.
- **C:** Do nothing for the terminal and only fix cards and menus.

## Constraints that are not negotiable
Terminal keys must keep reaching the shell and the TUI apps running in it; no server changes; drag and drop must keep working by mouse, touch and keyboard.
