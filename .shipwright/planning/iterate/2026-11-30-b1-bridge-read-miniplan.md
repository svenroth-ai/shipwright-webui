# Mini-Plan: b1-bridge-read (iterate-2026-11-30-b1-bridge-read)

## Approach

1. Vendor Leadwright's `leadwright-state.schema.json` (origin/main 1eb60d0) and
   re-vendor `preflight-input` / `preflight-result`; drop the no-longer-read
   `org-chart.schema.json`. The existing drift test is directory-driven, so the new
   file is covered automatically; add an assertion that it is vendored.
2. One reader `core/leadwright-state-reader.ts`: `O_NOFOLLOW` open + `fstat` on the
   same fd (lstat fallback where the platform has no `O_NOFOLLOW`), cache keyed by
   `mtimeMs:ctimeMs:size:ino`, validation by a small JSON-schema subset validator
   that refuses a schema keyword it does not implement.
3. Rewire every org reader onto it: `orgChartCore`, `readLeadOrgInfo` (cadence from
   `wake.schedule`, event wake = `not_scheduled`), `readLeadReportsTo` (audit parent
   lookup, independent of wake), domains, the roster composite (role from skill +
   output; adds skill/stage/status), the inventory composite (authority panel retired
   with a stated reason; the charter reader is deleted).
4. Client: mirror the new types; presence keys on 404 `leadwright_absent`; OrgPage
   header links and the wizard route host are gated on `present`.
5. Tests: two-assistant route test (AC1), spy-verified cache (AC2), drift
   positive/negative run against a scratch copy of Leadwright's schemas (AC3), a
   source scan for the legacy filenames with the wizard modules allowlisted by name
   (AC4), presence/route-gate unit tests + e2e fixtures moved to leadwright.json
   (AC5/AC6).

## Work breakdown

| Area | Files |
|---|---|
| Vendor + reader | `server/src/vendor/leadwright/*`, `server/src/core/leadwright-state-reader.ts`, `server/src/core/json-schema-subset.ts` |
| Org readers | `server/src/external/org/{org-chart,org-chart-lookup,assistants-view,domains,audit-append,routes}.ts` |
| Composites + routes | `server/src/routes/{org,org-writes,org-leads-composite,org-inventory-composite}.ts` |
| Types | `server/src/types/{org,org-inventory,leadwright-preflight}.ts`, `client/src/lib/orgApi*.ts` |
| Client gating | `client/src/hooks/useOrgChartPresence.ts`, `client/src/pages/OrgPage.tsx`, `client/src/components/wizard/LeadSetupWizard/LeadSetupWizardPage.tsx`, `client/src/components/org/leadNowDisplay.tsx` |
| Tests | server unit/route tests, `server/src/test/leadwright-state-fixture.ts`, client unit tests, `client/e2e/helpers/leadwright-state.ts` + the Org e2e specs |

## Alternative approach considered

Keep `org-chart.json` as the source and have Leadwright keep writing it — rejected
because Leadwright stopped writing it in 0A2 and the brief makes leadwright.json the
only source; a validator library (ajv) — rejected to avoid a new runtime dependency
for one closed schema; the subset validator fails closed when the schema grows.

## Risks

- The legacy wizard (verdict/commit) still reads/writes org-chart.json until B2/14C:
  scoped out, allowlisted by name in the AC4 scan.
- Authority panel loses its data (charters ignored upstream): retired visibly, 14B
  replaces it.
