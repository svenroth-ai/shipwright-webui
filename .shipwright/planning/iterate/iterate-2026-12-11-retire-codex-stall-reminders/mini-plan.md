# Remove the Codex terminal writer

Run-ID: iterate-2026-12-11-retire-codex-stall-reminders

1. Pin retained start notice, thread discovery, completion/delivery, campaign isolation, and absence of automatic terminal writes with timer-driven server tests. Replace the mixed watcher with a Codex task observer that has no terminal-write capability, accepts the existing terminal activity clocks, and keeps the launch window and the completion check at its default polling threshold. Keep the Inbox notice kind for launch and delivery, remove the reminder variants and obsolete persistence. Preserve the assistant answer and independent terminal signal readers.
2. Remove the launch prompt footer, parser, nudge helpers, budget, operator-input reset hook, and exclusive tests. Ignore old settings in the API and the file reader without rewriting on read; remove the Settings field and keep runtime mode, port and authentication controls.
3. Run Settings and Inbox checks on the isolated browser stack; retain server coverage for independent answer and launch behavior. Update FR-01.74 and the architecture description.

Alternative: keep the old writer behind a mode flag. Rejected because it leaves the same automated input path and obsolete preferences in place, even though no runtime needs a reminder.
