# Mini-Plan: chat-mission-tab

Spec: `.shipwright/planning/iterate/2026-12-20-chat-mission-tab.md`. Tests first in every step.

## Steps

1. **Slot registry (client, no chat import).** `components/external/chatSlot.tsx`: a provider placed in `TaskDetailPage` for chat view only, holding the one container element (created lazily, once per page mount and task), the registered places ("home", "mission") and the active place. Hooks: `useChatSlotHost(place, shown)` returns a ref callback for a place's box; `useChatSlotContainer()` returns the container for the portal. Pure helper `activePlace(places)` (mission when registered and shown, else home). Unit tests with jsdom: one container across re-renders and a StrictMode double mount, move on a change of the active place, fallback to home when the Mission place unmounts, removal on page unmount (E-2, E-3, E-4).
2. **Move with scroll and focus kept.** The move reads the conversation scroller's offset and "at the end" state and the focused element with its selection, moves the container with one `appendChild`, then restores (E-5, E-6). The scroller and message field are found by their existing test-independent hooks (a data attribute set by the chat, read by the registry as a plain selector string passed in by `TaskCenterPane`, so the registry stays free of chat knowledge). Unit tests for both restore paths.
3. **Portal in `TaskCenterPane.tsx`.** In chat view the centre card renders the home box (`useChatSlotHost("home", ...)`) and `createPortal(<ChatPane .../>, container)`. `active` is true when the active place is visible (E-7). Terminal and pending branches untouched (E-10). Update `TaskDetailPage.chat.test.tsx`.
4. **Mission middle.** Pure `missionMiddle(view, isDesignGate, phone)` returning `"chat" | "feed" | "designgate"` (E-9). `MissionBody` reads the task view from the existing context and renders, for `"chat"`, a `section` carrying `mc-op ft-card ft-term` with a positioned inner box registered as the "mission" place (E-8, E-11); for the other results the markup is exactly today's. Unit tests for the function and for MissionBody in the three cases plus terminal view unchanged.
5. **Styles.** Only what the Mission place needs so the card fills the middle column and `.chat-pane` fills the card, scoped to the new place; no change to existing Mission selectors (E-8, E-10, E-12).
6. **Browser flow** `client/e2e/flows/chat-mission-tab.spec.ts` against the stand-in CLI: criteria 1 to 6 and 8 on desktop size (draft and attachment kept, scroll kept at a mid position and at the end, a running answer and a permission card carried across, text area count 1, chat socket count 1 over ten switches, design gate, terminal view), criterion 7 on phone size.
7. **Docs.** One added sentence in regression guard 3 (`regression_guards.md`), an architecture note via the doc inbox, the ADR.

## Alternative considered

Two chat instances with the draft lifted into a store and the conversation re-read from the server on every switch. Rejected: a reconnect flash on every tab switch, running uploads and unconfirmed sends lost, two message fields in the document while both tabs are mounted (phone and tablet keep Mission mounted), and a second socket per task.

Showing the centre card itself over the Mission column with CSS. Rejected: the workspace row is `display: none` while the Mission tab is shown and its panes are sized in percentages by the three-pane layout; lifting one pane out means restructuring that layout for the terminal view too.

## Risks

- A hand-moved DOM node inside a React tree: React must never try to remove or re-insert the container itself. The container is a child of place boxes React renders as empty; the registry is the only code that attaches or detaches it.
- Scroll offset and focus are lost by the browser on a DOM move; both are restored explicitly and tested in a real browser, since jsdom has no layout.
- Mission is unmounted on desktop when the other tab is selected: the registry must move the container home before the Mission place's box leaves the document (layout effect cleanup), or the chat's DOM would be removed with it.
- The Mission middle's width rules use direct-child selectors; the new card must be a direct child carrying `.mc-op`.

## Revision after the plan reviews

The spec's section "Engineering criteria, revised after the four plan reviews" (R-1 to R-14) is binding and overrides the steps above where they differ. In short: the provider is always mounted beside `EditorHost`; the chat keeps its own scroll from a continuous record and restores on a change of place (step 2's selector hand-off is dropped); the Mission card is `ft-card ft-term mc-chat-place`, not `mc-op`; the Mission place's shown rule equals today's `feedShown`; the fall-back to the terminal from the Mission tab switches tabs; `chat-pane.spec.ts` and the terminal-view guard are part of the work; the browser flow gets the cases of R-13.
