# Mini-plan: 14A — Org page tree, inactive and archived assistants, restore confirmation

Run: iterate-2026-12-01-14a-org-page · Campaign assistant-sessions unit 14A · Complexity medium (FR-01.71)

## Goal
AS-8 / AS-18 (brief section 4, mockup 06-org): the Org page chart becomes the "Who steers whom" tree on `--g100`
with the operator as the top node (same white style); each node shows name, stage, state and one line and is one
link to `/org/assistants/:id`; inactive assistants are grey and dashed; their subscribers say "Wakes on an inactive
assistant"; archived assistants sit behind "n archived assistants", each with Restore; Restore asks
`leadwright state restore --preview` first and, above watches, confirms stage and subscribers before
`leadwright state restore --if-match <rev>` runs with the operator secret through WU B2's client.

Plus the binding MUST from the 14B doubt review: every org GET that spawns Leadwright refuses an explicit
`Sec-Fetch-Site: cross-site|same-site` (a missing header passes, operator decision 2026-12-01 for plain http over
Tailscale), shares one in-flight run per (command, id) and is bounded by a small global cap (429 busy).
And the three 14B lows carried into this spec (outputs path token, gate openSync, absent -> not set up).

## Work breakdown
1. Server `routes/org-cli-read-gate.ts`: `cliReadSiteGuard` + `createCliReadLimiter` (coalesce + cap, default 4).
2. `routes/org-assistant.ts`: skill + control-status behind the guard and the shared limiter; `cliRead` exported;
   gate deps carry `openSync`.
3. `routes/org-archived.ts`: `GET /api/org/archived` (reader only), `GET .../:id/restore-preview` (CLI, gated),
   `POST .../:id/restore` (operator-route guard + `runLeadwrightOperatorCli`, `--if-match <rev>`; 503 when unwired).
   Every route first checks the id is an archived assistant in the state file.
4. Wiring: `wireAssistantStart` returns its one operator-route guard; `external/routes.ts` hands it to the org
   router (same policy, same audit sink, no second sink on the audit file).
5. View: `OrgChartLeadView.wake {schedule, event, from}` (types + client mirror + sync test); archived/restore
   view types.
6. Client: `OrgChart.tsx` tree; `OrgArchivedList.tsx` (link, list, Restore with pending states, confirmation
   dialog, plain-word errors, invalidation of chart/roster/archived); `useOrgArchived`; fetchers; CSS.
7. Lows: fixed `invalid at /outputs` token; AssistantPage maps `leadwright_absent` to the not-set-up sentence.
8. Tests: gate (guard per spawning GET, coalescing, cap, failure frees slot), archived routes, chart tree,
   archived list, page tests; fixtures gain `wake`.

## Alternative approach considered
Put archived assistants into the existing `/api/org/org-chart` answer with their status, and let the client filter.
Rejected: every existing consumer of the chart (nav presence, board filters, wizard, inventory) assumes the chart
holds only chart assistants (brief 1.7); a separate reader-only route keeps that promise and is gated the same way.

## Out of scope
Re-vendor of the Leadwright schemas (9A owns it); switching an assistant active (later unit); the right-hand sheets
of the mockup (Outputs, What every assistant knows about you) and the New assistant button (9A); any change to the
operator-route guard rule itself (4A3).
