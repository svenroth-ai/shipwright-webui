# Architecture Brief: which test backs which promise

## The problem
Nobody can see which acceptance criterion is protected by a running test, which promises have no test, and which tests carry broken requirement tags.

## What would newly, permanently exist
Nothing that runs: one audit record, and comment or title edits in existing test files.

## Options
1. Do nothing.
2. A one-off audit record plus correction of broken tags and stale ids.
3. Add identifiers to every criterion and bind every test to one.
