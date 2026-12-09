# Decision drop kinds (agent-docs step 3 of 5)

Waiting drops classified: 62 (62 decision, 0 finished-work).
Rule: finished work = file split, lowered baseline, campaign wrap-up, wording fix, routine version bump, upkeep with no lasting rule. A changed limit users feel, a dependency choice and any rule that still holds is a decision. In doubt = decision.

| Drop | Title | Kind | Reason |
|---|---|---|---|
| iterate-2026-11-30-b1-bridge-read | One cached reader for Leadwright's state file replaces org-chart.json | decision | New single reader and failure mapping for Leadwright state; rule still holds |
| iterate-2026-11-30-b2-bridge-write | Every WebUI write to Leadwright goes through its CLI; legacy org writes answer 409 | decision | Rule that every write goes through the CLI plus an operator-route guard; still holds |
| iterate-2026-12-01-10-fold-learnings | Fold learnings through Leadwright's CLI; Inbox reads Leadwright's fold item | decision | Fold only on click, Leadwright owns the threshold; rule still holds |
| iterate-2026-12-01-14a-org-page | Org chart as a tree, archived list with preview-then-restore, and a site guard plus limiter on every Leadwright-spawning org GET | decision | Spawning org GETs must pass a site guard and a cap; rule still holds |
| iterate-2026-12-01-14b-assistant-page | One read-only page per assistant; CLI reads under /api/org/leads/:leadId, outputs validated as their own slice | decision | Route family and a separate outputs slice; structure still holds |
| iterate-2026-12-01-4a1-start-route | Server starts a Leadwright assistant's task as Claude Code, no shell | decision | WebUI owns an assistant task's pty, argv without shell; exception to CLAUDE.md rules still holds |
| iterate-2026-12-01-4a2-launch-once-liveness | An assistant session starts once across servers; a dead one is recorded, shown and resumed on request | decision | Start-once recorded on the task row; rule still holds |
| iterate-2026-12-01-9a-wizard | Create assistants through Leadwright's CLI from a five-step wizard | decision | All assistant creation goes through the CLI; rule still holds |
| iterate-2026-12-02-11-answer-route | Watcher answer route into a watched session | decision | Answer route with brakes before a pty write; rule still holds |
| iterate-2026-12-02-14c-learning-lines | Learnings lines are changed only through Leadwright's CLI; the file PUT keeps the shared documents | decision | Learnings lines change only through the CLI; rule still holds |
| iterate-2026-12-02-14d-assistant-item-actions | One shared action set for assistant items; design pages in an opaque origin | decision | One shared action set and a CSP sandbox for design pages; rule still holds |
| iterate-2026-12-02-4a3-start-contract-live | Start contract, live gate, plain-http operator guard | decision | Plain-http guard rule and contract file; rule still holds |
| iterate-2026-12-02-6-approval-route | Approve, decline, confirm and trust through Leadwright's CLI; plain-http Tailscale guard rule | decision | Operator approvals through the CLI and the plain-http guard rule; still holds |
| iterate-2026-12-02-7-messages-ui | Messages visible on both assistant pages and as Inbox items with their text; 14D hardening | decision | Message text read by owner CLI, null origin trusted in no mode; rules still hold |
| iterate-2026-12-02-9b-edit-dialogs | Assistant settings edited per Leadwright group with If-Match | decision | One group per save with If-Match, skill ledger; rule still holds |
| iterate-2026-12-02-board-task-state-search-triage-perf | Task state is a separate user-owned list next to the technical Session state; boardColumn stays the only column source | decision | Task state is separate from session state, boardColumn stays sole column source; rule still holds |
| iterate-2026-12-02-client-dep-alerts | Patch client advisories in range; pin katex by override, keep mermaid 11 | decision | Pins katex by override and keeps mermaid 11; dependency choice |
| iterate-2026-12-02-ws-cve-bump | Bump ws to 8.23.1 for CVE-2026-140009 | decision | Pins a ws floor and declares it a direct dependency of the published package; dependency choice |
| iterate-2026-12-03-12-watcher-items | Watcher items in the Inbox say what Approve does; the answer route's not-acting refusal stays | decision | Keeps the not-acting refusal and says what Approve does; behaviour users feel |
| iterate-2026-12-03-campaign-runtime-select | Campaign launch offers Claude or Codex only in Codextender mode | decision | Runtime picker only in Codextender mode; behaviour users feel |
| iterate-2026-12-03-watcher-under-session | A watcher's proposed answer sits under the Inbox session row it answers | decision | Placement rule for proposals follows the mockup; behaviour users feel |
| iterate-2026-12-04-webui-config-new-place | Read the Shipwright project files from .shipwright/config first, the root second | decision | Read the config place first and refuse links; rule still holds |
| iterate-2026-12-05-4-wake-task | Wake tasks: daemon-gated create, start with the contract v2 grammar, daemon-only close, hidden from lists | decision | Wake tasks are daemon-gated and hidden from lists; rule still holds |
| iterate-2026-12-05-5-go-executes | A proposing watcher's approved answer is sent once; Approve executes | decision | Approved answer is sent once with a write-ahead store; rule still holds |
| iterate-2026-12-05-9-trust-indicator | Trust indicator: N proposals in a row approved | decision | Trust indicator derived from existing items, read only; behaviour users feel |
| iterate-2026-12-05-compliance-b7-g2-h1 | Reconcile B7, G2 and H1 audit findings | decision | Doubt review: keeps the synchronous-block invariant of the answer route and the reconcile convention |
| iterate-2026-12-05-reminder-mail-sender | Reminder mail: a Sender address setting for the From header | decision | New sender setting with validation; behaviour users feel |
| iterate-2026-12-05-webui-bloat-gate-failclosed | The bloat check stops instead of judging against an empty or shadowed baseline | decision | Gate stops instead of passing on a missing or shadowed baseline; rule still holds |
| iterate-2026-12-05-webui-layout-diagnostics | Webui: layout test for the preview check and a warning for an incomplete migration | decision | Doubt review: new warning behaviour and the rule that the project list keeps rendering |
| iterate-2026-12-06-intent-pyramid-webui-u9a | Read the intent report in a dedicated reader and show it as one view | decision | Intent view reader with four states; behaviour users feel |
| iterate-2026-12-06-u9b1-webui-intent | The Command Center intent file starts as assumptions | decision | Product intent file for the Command Center, human-owned confirmation; stands as product record |
| iterate-2026-12-06-u9b2-capability-map | Intent-view criteria belong to the Ship's Log requirement; capabilities live in the FR table | decision | Capability column and criteria placement; a new FR row needs a capability |
| iterate-2026-12-07-0-top-bar | Status bar of the installed app takes the page colour | decision | Status bar takes the page colour, colour fenced by a test; convention, user feels it |
| iterate-2026-12-07-assistant-work-start | A daemon-only route starts assistant work sessions in listed projects | decision | Second narrow daemon-only path that spawns Claude; rule still holds |
| iterate-2026-12-07-assistant-work-ui | Done on an assistant's work card goes through close, asked first | decision | Done goes through close and asks first; behaviour users feel |
| iterate-2026-12-07-frontend-delivery-performance | Deliver the built client compressed, cached and split per screen | decision | Compressed, cached, per-screen delivery with a size budget; limit still enforced |
| iterate-2026-12-07-markdown-save-fidelity | Editor save keeps the original source of unchanged blocks | decision | Save keeps the original source of unchanged blocks; behaviour users feel |
| iterate-2026-12-07-mobile-shell | One shell for three widths: tab bar, icon rail, sidebar | decision | One width source decides navigation; rule still holds |
| iterate-2026-12-07-org-ui-fixes | Lazy pages import their own stylesheets; Watched by is a tab-row chip | decision | Each lazy page imports its stylesheets, enforced by a guard test; rule still holds |
| iterate-2026-12-07-skill-edit | Skill files are edited as plain text through Leadwright | decision | Skill files edited as plain text through Leadwright; behaviour users feel |
| iterate-2026-12-07-touch-foundations | Touch basics through stylesheets: halo for free-standing controls, real size for stacked ones | decision | 12px text floor, 44px targets and halo rule; limit users feel |
| iterate-2026-12-08-1-board-phone | Board touch layout: one column on the phone, Undo instead of a question | decision | Touch board layout and Undo; amends DO-NOT 26, behaviour users feel |
| iterate-2026-12-08-10-build-staging | Build into staging; move a passing build into client/dist file by file | decision | Build into staging, move file by file; rule still holds |
| iterate-2026-12-08-14-shared-elements | Shared touch elements live in two touch-scoped stylesheets | decision | Two touch-scoped stylesheets and opt-in classes; structure still holds |
| iterate-2026-12-08-2-board-desk | Desktop board reuses the phone and tablet lane strips; create dialogs open after their menu | decision | Desktop reuses the lane strips, dialog hand-off rule; behaviour users feel |
| iterate-2026-12-08-3-task-detail | Task detail: one tree, three layouts | decision | One tree, three layouts, panes stay mounted; rule still holds |
| iterate-2026-12-08-4-md-editor | Phone editor is a CSS layout over one component tree | decision | Phone editor is a CSS layout over one component tree; rule still holds |
| iterate-2026-12-08-5-inbox | Inbox details are a panel or a sheet, rows share one action card | decision | Shared RowCard, swipe never runs an action; rule still holds |
| iterate-2026-12-08-6-triage | Triage action forms are held by the page, not by the row | decision | Action forms held by the page, not the row; rule still holds |
| iterate-2026-12-08-7-org | One shared Org panel look and one dialog shell for the Org pages | decision | One Org panel look and dialog shell; structure still holds |
| iterate-2026-12-08-8-shipslog-projects | One logbook grid, grade details in place, own remove dialog | decision | One fixed-track grid, FormDialog for removal; structure still holds |
| iterate-2026-12-08-9-settings-diag-more | Phone Settings is a list with one card per address | decision | Phone Settings is a list with one address per card; behaviour users feel |
| iterate-2026-12-08-campaign-board-state | Unite the main and worktree view of a campaign | decision | Union rule for main and worktree view and a quiet-day limit; behaviour users feel |
| iterate-2026-12-08-triage-fixref | WebUI reads the triage fix reference | decision | Doubt review: adds a field to the typed reader contract; no-UI choice has a stated condition |
| iterate-2026-12-09-11-pwa | Installable app: precache-only service worker with kill switch | decision | Precache-only service worker with kill switch; cache boundary rule still holds |
| iterate-2026-12-09-12-motion-skeletons | Skeleton cards for the network lists and one phone page transition | decision | Skeleton cards and one phone transition; behaviour users feel |
| iterate-2026-12-09-agent-docs-webui-conventions | Distil conventions.md to current-state rules (agent-docs step 2) | decision | Doubt review: states the lasting rule that conventions.md holds rules only |
| iterate-2026-12-09-mcp-config-path | Optional mcpConfigPath launch-reply field | decision | Optional launch-reply field and contract version rule; still holds |
| iterate-2026-12-09-revendor-leadwright-contracts | Re-vendor the Leadwright contract files from its main and keep older state files readable | decision | Byte-for-byte vendoring and a named shim for one retired key; rule still holds |
| iterate-2026-12-09-triage-reader-parity | WebUI triage reader follows the shared tool on damaged input | decision | Doubt review: changes reader behaviour on damaged input and pins an allowlist guard |
| iterate-2026-12-09-webui-chain | Requirement to test chain recorded; broken test tags repaired (U9d) | decision | Doubt review: records the choice against binding every test to an id and a removal rule |
| iterate-2026-12-09-webui-reqs | Requirements text matches current behaviour (U9c) | decision | Doubt review: states the edit rule for requirements (code evidence, owner question) |
