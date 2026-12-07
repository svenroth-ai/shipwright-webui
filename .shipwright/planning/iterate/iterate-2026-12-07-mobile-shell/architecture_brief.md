# Architecture brief

## Problem
A local web app for managing software projects is used on desktop, tablet and phone. On the phone,
navigation sits behind a hamburger drawer, header controls crowd each other, and dialogs are desktop-shaped.
The owner signed off a clickable prototype: bottom tab bar on phones, icon rail on tablets, unchanged desktop,
header search, bottom sheets. A campaign will restyle each screen afterwards and needs shared building blocks.

## Proposed change
In the existing React client: one width-class source (3 widths, touch/mouse); a tab bar and a More page below
600 px; icon rail by default for medium widths and touch; extend the shared page header with a search opt-in and
measured fit levels; a Sheet component on the existing Radix Dialog; a segmented control and an undo toast.

## Options
1. Extend the existing shared components in the web client, screens opt in.
2. Replace per-screen headers with one global shell header configured by each screen.
3. Build a separate mobile route tree / app for phones.
4. Adopt a third-party mobile UI / sheet library.

## Permanent additions
No new runtime dependency, no server change, no new persisted data beyond one session-storage flag.
