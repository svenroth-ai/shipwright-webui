# Architecture Brief: do not change the served web app before its build checks pass

## The problem
An update of the app builds the new web app straight into the folder the running
server serves, and checks it only afterwards. When a check fails, the operator
is left with an unchecked new web app under the old server and is told that
nothing was touched. It only happens for a local build of an unmerged state,
and then it is confusing and can break the UI.

## What already exists here
- One build plugin that precompresses the output and enforces a size budget and a naming rule.
- Two production start scripts (PowerShell, shell) that install, build, then hand a restart to a detached helper.
- A server that reads the served folder on every request (no caching of files in memory).

## What would newly, permanently exist
A second output folder next to the served one that each build writes to, and a
step that moves a checked build into the served folder. The build plugin keeps
it correct; its tests guard it.

## Options on the table
- **A:** Build into a second folder, then swap the two folders by renaming them.
- **B:** Build into a second folder, then move the files into the served folder one by one in a fixed order.
- **C:** Keep building in place; copy the old folder aside first and copy it back when a check fails.
- **D:** Give each build its own folder and point the server at the newest one.
- **E:** Do nothing but correct the message of the start scripts.

## Constraints that are not negotiable
Windows and macOS. The old server keeps running and serving while the build
runs. No new server route and no new API field.
