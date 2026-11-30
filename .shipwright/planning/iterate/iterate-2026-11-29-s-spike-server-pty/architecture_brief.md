# Architecture Brief: assistant-sessions spike (WU unit S)

## The problem
Before the assistant-session launch path is built, six assumptions about the Claude Code CLI, the WebUI's embedded
terminal and the Leadwright CLI on Windows must be checked by real runs, so later units are planned on facts.

## What would newly, permanently exist
Nothing in the product. A findings document and four probe scripts under scripts/spike-* that nothing imports or runs.

## Options
- Do nothing; build the later units on the brief's assumptions and fix surprises there.
- Run the probes once and record findings only in the campaign brief, without keeping probe scripts.
- Run the probes, keep the probe scripts (unwired) and a findings document with a per-unit plan-change table.
