# Architecture brief

Need: a local web board that lists tasks per project must also show the changes
and campaigns of projects driven by a new command line tool (`sw`). The tool's
only supported reading interface is `python -m sw status --json`, run inside the
project folder; it takes up to about a minute on a large project. The operator
opts each project in. The board polls its task endpoint every 2 seconds.

Proposed: one server-side reader that runs that command in the background,
caches the last result in memory per project, and feeds the existing task-list
and campaign endpoints as read-only entries (not persisted). The task list adds
them only on an explicit query parameter used by the board.
