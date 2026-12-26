# Chat screen: a message field returns, inside the chat folder and only in chat view

Run-ID: iterate-2026-12-19-chat-ui · FR-01.86 · Spec: `.shipwright/planning/iterate/2026-12-19-chat-ui.md`

## Context

The chat engine (`iterate-2026-12-19-chat-engine-server`) had no screen. ADR-034 removed the chat composer; DO-NOT #3 and guard spec 35 forbade any chat surface on the page. The operator wants a chat like the Claude apps, above all on a phone, and must never be blocked when it fails: the terminal stays the default and stays complete.

## Decision

1. A chat screen is mounted in the terminal's place, only when Settings `taskView` is `chat` and the task can run as a chat (a Claude task no assistant has claimed). The decision lives in one place (`client/src/lib/taskViewMode.ts`); until it is known, the page shows neither and the launch buttons are inert.
2. DO-NOT #3 is amended, not removed: a message field and every `chat-*` test id exist only inside `client/src/components/chat/`, and exactly one file outside that folder imports it (`components/external/TaskCenterPane.tsx`). Spec 35 keeps guarding the default page, and a meta-test guards the single mount point.
3. The page renders the server's own wire model (`client/src/types/chatWire.ts`, a verbatim mirror with a drift guard). No chat UI library; markdown goes through the existing renderer, with a code-block header and copy button in the chat only.
4. A message carries an id made by the page. The server echoes it on the accepted message and on a refusal, and writes a given id to Claude once. The page clears the message field only on that acknowledgement.
5. For a chat task the entry points that would start a terminal are inert and say why: Launch, Resume, launch-failure recovery, design-gate approval. The next unit routes them into the chat (Launch becomes "Start" and sends the task's start command as the first message; Resume disappears).
6. "Stop terminal session" in the task menu also ends a live chat and reads "Stop chat session" for a chat task.

## Alternatives rejected

- **A chat tab beside the terminal.** One process owns a Claude session; two live views of one session cannot exist. The switch is per task, through stop and resume (unit 4).
- **Reusing the Mission transcript components.** They read the session file once a second; the chat is a live socket with cards that wait for an answer.
- **Acknowledging a send by its text.** Two tabs or a reconnect can show the same text twice; only an id tells a lost acknowledgement from a second message.
- **Dropping a send whose socket closed during the start.** It was built in one review round and left the chat in "starting" for ever; removed. The same-id rule alone prevents a duplicate.

## Consequences

- After a server restart the page shows no earlier messages although Claude still knows them. A later unit reads them from the session file; until then the Mission tab shows the history.
- A chat task cannot be launched with its start command yet (unit 3). The chat itself works by typing.
- A refused chat logs two browser console errors (the 403 at the socket handshake and at the request for the reason). They are the designed answer of the server.
- Dictation is proven with a stubbed recogniser only; real dictation and the on-screen keyboard are not proven on a physical phone.
- The disabled Launch and Resume state their reason only as a tooltip, which a touch user does not see. Accepted for one unit.

## Review record

External plan review (two models), internal plan and architecture reviews, external code review (both "revise", accepted points fixed), spec review, code review and adversarial review over four fix rounds; the last full round returned no finding. The internal plan review found six wrong assumptions before the build, two of them user-facing (Launch would have blocked the chat for about 30 minutes; a refused first message would have been lost). Visual review: six screens on desktop and phone in the capture bundle, the refusal pane from two separate screenshots; approved.

## Subsequent scoped extension: skill creation

FR-01.84 adds a second explicit mount, `components/wizard/AssistantWizard/CreatorChat.tsx`, for the operator-owned skill conversation. It imports only `ChatPane` and uses the same message field, feed and wire protocol with the separate native Creator WebSocket. All other imports from the chat folder remain fenced. Task view settings, ordinary task eligibility and the default terminal remain governed by the original decision.
