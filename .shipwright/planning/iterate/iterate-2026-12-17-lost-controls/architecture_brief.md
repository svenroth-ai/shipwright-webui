# Architecture Brief: lost-controls

## The problem
Three behaviours the specification promises are not in the app: a waiting question in the Inbox cannot be dismissed, a pull request link on the Mission tab shows no live open or merged status, and a pending automatic launch started on one task survives a switch to another task for up to 30 seconds.

## What would newly, permanently exist
Nothing. This changes machinery that already exists: the Inbox row actions and details, the Mission pull request links, and the launch coordinator context scope.

## Options on the table
- **A:** Restore all three as promised.
- **B:** Reword the promises to match the current behaviour.
- **C:** Do nothing.
