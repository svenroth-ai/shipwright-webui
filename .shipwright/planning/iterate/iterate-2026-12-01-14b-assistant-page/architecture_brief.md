# Architecture Brief: assistant page (read-only)

## The problem

The operator has no place in the Command Center that shows one AI assistant as a whole: what job
(skill) it does, how it is set up, whether its skill is under control, what it learned and what it
has finished. The Org page shows only a compact card per assistant. Later units need such a page to
hang edit dialogs and approval actions on.

## What already exists here

- An Org page with one card per assistant, read from Leadwright's state file through one validated
  reader (the WebUI never writes that file).
- One client for the Leadwright command line (no shell, exit codes mapped to HTTP, contract version
  pinned); Leadwright owns the commands that show a skill's SKILL.md and whether it is under control.
- A read-only document viewer dialog, a learnings read route, and a roster read with each assistant's
  current activity.

## What would newly, permanently exist

A page per assistant and three browser-facing read routes behind the existing org route guard: one
answered from the state file, two that run a read-only Leadwright command each time the page asks.
The state-file reader also starts validating the outputs section (on its own, so damage there does
not hide the rest). Kept correct by the existing contract pins and a type-mirror drift test.

## Options on the table

- **A:** a new page with its own read routes; outputs read from the state file, skill text and
  control status through the Leadwright command line.
- **B:** enlarge the existing Org page card in place (expand/collapse) instead of a separate page.
- **C:** read outputs through the Leadwright command line too (`output list`) instead of the state file.
- **D:** do nothing until the edit dialogs exist, and build the page together with them.

## Constraints that are not negotiable

The WebUI reads Leadwright's state file only through its validated reader and talks to Leadwright
only through its command line client; Leadwright features show only when Leadwright is set up; the
approved mockup (07-assistant) is the design.
