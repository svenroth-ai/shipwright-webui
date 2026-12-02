# Mini-Plan: 10-fold-learnings (iterate-2026-12-01-10-fold-learnings)

## Approach

1. Reader: validate the `items` slice of `leadwright.json` on its own
   (`core/leadwright-state-items.ts`, the same pattern as WU 14B's outputs slice), so a
   damaged items subtree empties only the fold reminders and never blanks the Org pages.
2. Routes (`routes/org-learnings.ts`):
   - `POST /api/org/leads/:id/learnings/list` -> `leadwright learning list <id>` (no secret),
     registered on `/api/org/*` (host allowlist + `orgWriteGuard`). POST because the command
     also reconciles Leadwright's one `learning_fold` item, and no new GET spawns the CLI.
   - `POST /api/org/leads/:id/learnings/fold` body `{listHash}` ->
     `leadwright learning fold <id> --if-match <listHash>` through `runLeadwrightOperatorCli`
     (secret on stdin), behind host allowlist + `orgWriteGuard` + the operator-route guard.
     Mounted on the 4A1 start router from `external-routes-wiring.ts` (keeps the grandfathered
     `external/routes.ts` unchanged) with ONE shared operator-route audit sink.
   - `GET /api/org/learning-fold-reminders` -> the open `learning_fold` items of the state file
     through B1's reader (no CLI); the 5-line threshold stays Leadwright's.
   - The reply projection drops the CLI's host `path`; refusals reach the browser as status,
     code and slug reason only (shared `answerCliOutcome`, extracted from 14B's `cliRead`).
3. Client: `AssistantLearned.tsx` renders the CLI's lines with their folded state, Fold sends
   the `listHash` it showed, shows "Folding…" while the CLI runs, invalidates
   `["org","lead-learnings",id]` (the list key sits under it) and the reminder key; a 412 is
   read again and said. If Leadwright cannot list, the file is shown read-only and Fold is off.
   Inbox: `FoldReminders.tsx` above the project groups, counted in "(N open)", link to the
   assistant page; absent hides, broken is said.
4. Types: `server/src/types/org-learnings.ts`, client mirror `client/src/lib/learningsApi.ts`,
   drift guard `org-learnings-schema-sync.test.ts`.

## Work breakdown

| Area | Files |
|---|---|
| Reader | `server/src/core/leadwright-state-items.ts`, `server/src/core/leadwright-state-reader.ts` |
| Routes | `server/src/routes/org-learnings.ts`, `server/src/routes/org-assistant.ts`, `server/src/routes/org.ts`, `server/src/external-routes-wiring.ts`, `server/src/types/org-learnings.ts` |
| Client | `client/src/components/org/assistant/AssistantLearned.tsx`, `AssistantSections.tsx`, `client/src/pages/AssistantPage.tsx`, `client/src/pages/inbox/FoldReminders.tsx`, `client/src/pages/InboxPage.tsx`, `client/src/lib/learningsApi.ts` |
| Tests | server route + wiring + schema-sync + gated real-CLI test; client AssistantLearned, FoldReminders, AssistantPage |

## Risks

- `learning list` writes (reconciles the item): the list is a POST behind `orgWriteGuard`.
- Two operator routes, one audit file: separate sinks would rotate each other's live file.
- WU 6 (items aggregator) and 14D (item actions) will want the same items slice: they reuse it;
  the fold reminder must not be shown twice once 6 lists items (Carried over to 6).
