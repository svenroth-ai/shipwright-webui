# The chat in the Mission tab: one chat, moved between two places, not two chats

Run-ID: iterate-2026-12-20-chat-mission-tab · FR-01.86 · Spec: `.shipwright/planning/iterate/2026-12-20-chat-mission-tab.md`

## Context

With the task view set to chat, the operator wants the chat in both places of the task page: where the terminal is ("Files & Chat" tab) and where the Mission tab shows the read-only activity feed. The chat keeps everything in component state (its connection, the text being typed, attachments, unconfirmed sends, the reading position). A second mounted chat would be a second connection and a second message field, and a chat mounted only in the visible tab would lose all of that on every switch. Only one file may import the chat folder (regression guard 3).

## Decision

1. The chat is still created once, by `client/src/components/external/TaskCenterPane.tsx`, and rendered through a portal into one container element. `client/src/components/external/chatSlot.tsx` owns that element and attaches it to the visible place: the centre card ("home") or the Mission middle ("mission"). React sees one position, so nothing remounts.
2. The Mission place is active only while it is registered and actually shown; otherwise the container is at home. Moves run in layout effects, on mount and on cleanup, with `Element.moveBefore` where the browser has it and `appendChild` otherwise. Place boxes render no React children; the registry moves the container and never touches its children.
3. The provider is always mounted on the task page; the container is created only for a task shown as a chat and once per page and task.
4. The chat keeps its own reading position (`client/src/components/chat/ChatFeed.tsx`): while visible it records whether the reader is at the end, else the first message in view and its offset, and restores that when its place changes. Nothing is recorded in the one render between a move and its restore, because the plain move resets the scroller's offset.
5. The Mission middle for a chat is a reading-surface card (`.ft-card.ft-term.mc-chat-place`), not the activity card: that card switches the text tokens to light ones, which would put light text on the chat's light message dock.
6. A design gate keeps its card in the Mission middle. The phone's Mission tab is unchanged; the phone has its own Chat tab. Leaving the chat for the terminal from the Mission tab switches to the other tab.
7. The registry is for the chat only. A second component that wants to use it needs its own decision.

## Alternatives rejected

- **Two chat instances, one mounted at a time, with the draft in a store and the conversation re-read on every switch.** A reconnect on every tab switch, running uploads and unconfirmed sends lost, two message fields while both tabs are mounted on tablet and phone.
- **Laying the centre card over the Mission column with CSS.** The overlay would have to copy the Mission column's width rules and break with every layout change there; the three-pane layout sizes its panes in percentages and is hidden as a whole.
- **A shared store above both tabs with two thin views.** The cleanest in React terms, but it rewrites the chat folder and needs a second file that mounts chat code. It is the way out if the moved element keeps causing defects.
- **No chat in the Mission tab, only a link to the other tab.** Against the operator's decision; it remains the fallback if the move proves unreliable.

## Consequences

- The chat cannot be shown in both places at the same time.
- A hand-moved element inside a React tree is a new boundary: changes to the chat's mount, the Mission layout or effect ordering must keep the DOM contract of decision 2.
- In the Mission tab, file paths in the chat's text are plain text; the activity feed it replaces offered chips that open the viewer.
- For one message taller than the screen, the reader lands in the same message after a switch but not necessarily at the same text, because the two columns wrap differently.
- Unit 4 adds the terminal to the Mission middle through `missionMiddle` and the view gate in `MissionBody`.

## Review record

External plan review and external architecture review (two models each), internal plan review (four high findings, all adopted before the build) and internal architecture review, spec review (pass), code review (five low), external code review (one real defect: an anchor message shorter in the wider column could leave the view; fixed), adversarial review (one high: without `moveBefore` the reader landed at the top after switching back from the Mission tab; fixed and pinned by a browser variant that removes `moveBefore`, red without the fix), a second code review at the finalized head (one high: after returning from the Mission tab a scroll was no longer recorded until the feed re-rendered; fixed and pinned by a unit case and a browser step), visual review on desktop and phone.
