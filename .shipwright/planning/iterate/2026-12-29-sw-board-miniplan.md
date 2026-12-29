# Mini-plan: board for Shipwright 2.0 projects

1. `core/sw-status-reader.ts`: run `python -m sw status --json` (execFile, fixed
   arguments, no shell, 180 s limit), check `schema_version`. The command took 47 s
   on the first 2.0 project, so `read()` never waits: last result plus at most one
   background refresh per project, pause of at least 60 s. One shared instance.
2. `core/sw-board.ts`: map the snapshot to task cards and campaigns, marked `readOnly`.
3. `GET /api/external/tasks?changes=only` answers the cards of 2.0 projects. Only the
   board asks, so Inbox, Projects, Mission and daemons see the list as before.
4. `GET /api/campaigns/:projectId`: a 2.0 project answers from the snapshot, not from files.
5. Client: read-only cards and rows offer no menu, launch, drag or task page;
   read-only campaigns offer no start or launch.
6. Alternative considered: store the changes as tasks in the session store.
   Rejected: a second copy of Shipwright 2.0 state that must be reconciled, and
   every task consumer would act on tasks with no session.
7. Tests first for reader, mapping, endpoints and client; one browser test with a
   stub `sw` package in a temporary project.
