# Mini-Plan: b2-bridge-write (iterate-2026-11-30-b2-bridge-write)

## Approach

1. Freeze: one target list (`legacy-write-freeze.ts`); the file PUT refuses frozen
   targets with 409 `moved_to_leadwright_json` before any size check, lock or write;
   both commit routes answer the same 409 without reading the body; delete the
   legacy write modules; remove the charter PUT route and the LeadCard charter tile.
2. Transport: extract the spawn/timeout/cap/stdin runner from the pre-flight transport
   into `leadwright-process.ts` (`windowsHide: true`, `shell: false`); the pre-flight
   respects check-setup's exit code.
3. CLI client: vendor `leadwright-cli-contract.json`, pin contractVersion 1, map exit
   codes to outcomes and HTTP; operator calls check `contract` first and put the
   secret (secrets-contract v2 discovery, read fresh) in the stdin object only.
4. Guard: Hono middleware on `resolveTrustedOrigins` (Sec-Fetch-Site same-origin +
   trusted Origin, 403 otherwise, audit with User-Agent). Not mounted yet.
5. B1 carry-overs: reader retry / error-code-only detail / racy-git / slice-only cache;
   learnings_path; roster single read; parent_lead_id; LeadCard parent name; shared
   not-set-up component; test rename; wizard client shows the moved notice.
6. Record the carried-over items that need a later unit in 9A / 4A1 / 6 live specs.

## Work breakdown

| Area | Files |
|---|---|
| Freeze | `server/src/external/org/{legacy-write-freeze,file-write,commit,routes}.ts`, `server/src/routes/{org,org-lead-setup-wizard}.ts`, deleted `commit-writes`, `commit-validate`, `org-file-lock` |
| Transport + client | `server/src/core/{leadwright-process,leadwright-cli-client,leadwright-operator-secret,leadwright-preflight-transport}.ts`, `server/src/vendor/leadwright/*` |
| Guard | `server/src/lib/operator-route-guard.ts` |
| Reader + carry-overs | `server/src/core/leadwright-state-reader.ts`, `server/src/external/org/{org-chart-lookup,audit-append,lead-doc-read,beat-register-release-audit,decisions-audit}.ts` |
| Client | `LeadCard.tsx`, `OrgPage.tsx`, `LeadInventoryPage.tsx`, `LeadwrightNotSetUp.tsx`, `LeadSetupWizardPage.tsx`, `VerdictStep.tsx`, `leadSetupWizardApi.ts`, `MarkdownEditorModal.tsx`, deleted `orgMarkdownFileApi.ts` |
| Tests | unit tests next to each module; `org-page.spec.ts` charter e2e |

## Alternative approach considered

Route the four remaining direct writers through the CLI now — rejected: Leadwright's
contract v1 has no command for shadow decisions, audit lines or beat registers. Keep
the legacy wizard writing and only hide it — rejected: the brief requires the write to
answer 409 and write nothing, for any caller.

## Risks

- Every caller of the old commit route gets 409 until 9A: intended; the wizard shows it.
- The guard is unmounted: tests prove it; 4A1/6 must mount it (carried over).
