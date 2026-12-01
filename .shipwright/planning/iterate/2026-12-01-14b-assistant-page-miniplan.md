# Mini-Plan: 14b-assistant-page (iterate-2026-12-01-14b-assistant-page)

## Approach

1. Reader: validate the `outputs` slice of `leadwright.json` on its own
   (`core/leadwright-state-outputs.ts`), so a damaged outputs subtree empties only
   "What it finished" and never blanks the Org pages (B1's slice rule).
2. View: `external/org/assistant-page-view.ts` projects one non-archived assistant
   (settings, reports-to, derived manages, approver, wake, roots, budget, finished =
   approved + rejected outputs, newest first) with B1's `chartParent` rule.
3. Routes (`routes/org-assistant.ts`, registered on `/api/org/*`): the page view
   from the reader; `skill show` and `skill control-status` through B2's one CLI
   client. Every route passes `requireChartLead` before the CLI runs. A reply is
   believed only when it names the command run and carries the fields used.
   The absolute `skillMdPath` never reaches the browser.
4. Client: `pages/AssistantPage.tsx` (route `org/assistants/:assistantId`,
   presence-gated) plus `components/org/assistant/*`: job card (skill name opens
   `OrgDocViewerModal`; control hint with a pending state), settings rows, Doing now
   (roster Now line), Waiting for you placeholder (14D), What it learned (existing
   learnings route; Fold placeholder, WU 10), What it finished (5 + More dialog).
   Edits, Fix and Fold are placed disabled; 9B / 10 wire them.
5. Types: `server/src/types/org-assistant.ts` mirrored verbatim in
   `client/src/lib/assistantApi.ts`, drift guard `org-assistant-schema-sync.test.ts`.
6. Entry point: the Org page's lead card name links to the page.

## Work breakdown

| Area | Files |
|---|---|
| Reader | `server/src/core/leadwright-state-reader.ts`, `server/src/core/leadwright-state-outputs.ts` |
| View + routes | `server/src/external/org/assistant-page-view.ts`, `server/src/routes/org-assistant.ts`, `server/src/routes/org.ts`, `server/src/types/org-assistant.ts` |
| Client | `client/src/pages/AssistantPage.tsx`, `client/src/components/org/assistant/*`, `client/src/lib/assistantApi.ts`, `client/src/router.tsx`, `client/src/components/org/LeadCard.tsx`, `client/src/pages/OrgPage.tsx` |
| Tests | `server/src/routes/__tests__/org-assistant.test.ts`, `server/src/types/org-assistant-schema-sync.test.ts`, `client/src/pages/AssistantPage.test.tsx`, `client/src/lib/assistantApi.test.ts`, `client/src/pages/OrgPage.test.tsx` |

## Risks

- No change to the CLI client (4A1 changes it in parallel): the route checks the
  reply's `command` itself.
- `outputs` grows without bound; the page view returns every finished output (the
  More dialog lists all). Acceptable for v1 (one file, Leadwright-owned); paging is a
  follow-up if it ever gets large.
