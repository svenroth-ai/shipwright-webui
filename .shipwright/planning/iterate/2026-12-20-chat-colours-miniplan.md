# Mini-Plan: chat-colours

Spec: `.shipwright/planning/iterate/2026-12-20-chat-colours.md`. Design: `iterate-2026-12-20-chat-colours/design/chat.html`.

## Steps

1. Tests first: `modelLabel` forms (E-6), the contrast test over the token blocks (E-7), the hook's signals (E-2), the activity line without dot, the pills without arrow.
2. `chat.css`: two token blocks scoped by `[data-chat-appearance]`, every rule moved to the tokens, bubble, tool line, code block, controls, sizes of the draft, 700 px column. Split into `chat.css` and `chat-tokens.css` if needed.
3. Hook for the resolved appearance (shared signals with the terminal), attribute on the pane, the card in both places and the portalled menus.
4. `ChatActivity.tsx` (no dot, running state per E-5), `ChatChips.tsx` (no chevron), `chatModelMode.ts` (version), Settings help text.
5. Browser flow (E-11), run on both projects; existing chat specs.
6. Screenshots of the real app in both variants on desktop and phone for the operator.

## Alternative considered

Re-point the card's shared tokens (`--ink`, `--card`, ...) as `.mc-op` does. Rejected: the chat sits in `.ft-card`, whose tokens other content of the card and the portalled menus also read; a chat-owned set scoped by one attribute changes nothing outside the chat and is what the contrast test can read.

## Risks

- A portalled menu or the card's header band keeps the old colours: covered by E-3 and the browser flow.
- Reduced motion hides the running state: covered by E-5.
- Mission visual baselines: they run with the terminal view, the chat is not in them.
