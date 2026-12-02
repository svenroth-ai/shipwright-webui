# Mini-Plan: 6-approval-route (iterate-2026-12-02-6-approval-route)

## Approach

1. Routes (`server/src/routes/org-approvals.ts`), all through Leadwright's command line, never a file write:
   - `POST /api/org/items/:itemId/approve` and `.../decline` (decline needs a reason) -> `leadwright item approve|decline <id> [--reason=<text>]`
   - `POST /api/org/outputs/:outputId/confirm` -> `leadwright output confirm <id>`
   - `POST /api/org/leads/:leadId/trust` body `{approver, trusted}` -> `leadwright state trust set|clear ...`
   - All four use `runLeadwrightOperatorCli` (operator secret on stdin), mounted on the 4A1 start router inside `wireOperatorRoutes` behind `every(hostAllowlist, orgWriteGuard, operatorGuard)` with ONE shared audit sink.
   - CLI outcomes map through `leadwrightCliHttp`; 502 `outcomeUnknown` means re-read before retry. Replies are projected to small views; anything else is 502 `leadwright_reply_invalid`.
   - `GET /api/org/assistant-items` (reader only, no CLI): every open item of `leadwright.json` `items` except `learning_fold` (the fold reminder already shows it), oldest first.
2. Guard rule for plain-http Tailscale (decided 2026-12-01): a present Sec-Fetch-Site must be same-origin; when absent a present, trusted Origin is enough; neither present is refused. The guard test files are updated accordingly.
3. Reader/contract: re-vendor Leadwright's CLI contract and state schema from origin/main (99da696), add `maxItems` to the schema subset validator, `card_proposal` item kind, CLI client command names for `item` and `state trust`.
4. Client: `itemsApi.ts` (mirrors, list, `setApproverTrust`), `AssistantTrust.tsx` switch in the assistant settings "Approved by" row (pending state, Leadwright's warning shown, never blocks), Inbox `AssistantItems.tsx` banners counted as open with a link to the assistant. No Approve/Decline buttons yet (unit 14D uses the routes).
5. Assistant page view gains `trustsApprover`.

## Risks

- Guard change touches every operator route (start, fold, approvals): all pinned tests move together.
- Reason text is operator input passed to a CLI: `--reason=` form, length/control-character limits.
- Re-vendoring the contract may expose validator gaps (found: `maxItems`).
