# Architecture Brief: the task chat in the Mission tab

## The problem

A task page has two tabs: Mission (overview, a read-only activity feed in the middle, an info panel) and Files and Chat (files, the chat, a viewer). When a task is worked as a chat, the operator wants the chat in the middle of the Mission tab as well. It must be the same chat: the text being typed, attachments, the reading position, pending permission and question cards and the one server connection must survive a tab switch.

## What already exists here

- The chat is one React component with all its state in component state (socket, draft, unconfirmed sends, scroll in the DOM). Unmounting it loses that state.
- The Files and Chat row is always mounted and hidden with CSS while the Mission tab is shown, so the chat keeps running there. The Mission body is unmounted on desktop when the other tab is selected and kept mounted but hidden on phone and tablet.
- A fence allows exactly one file to import the chat folder, and a regression guard names that file as the only mount site.
- The chat pane fills a positioned parent of definite size and takes its colours from a card ancestor.
- Portals are used for overlays only; nothing shows one component instance in two places.

## What would newly, permanently exist

- A small registry that owns one container element per task page and attaches it to the visible place (the centre card or the Mission middle). The chat is rendered once, through a portal, into that container.
- A hand-written DOM move with explicit restore of scroll offset and focus.
- One pure function deciding what the Mission middle shows (chat, feed, design-gate card).

## Options on the table

- **A:** One chat rendered through a portal into a container element that is moved between two places (the plan).
- **B:** Two chat instances, only one mounted at a time; the draft lifted into a store, the conversation re-read from the server snapshot on every switch.
- **C:** Keep the chat where it is and lay the centre card over the Mission middle with CSS.
- **D:** Lift all chat state (socket, reducer, draft) into a provider above both tabs and render two thin views of it.
- **E:** Do not show the chat in the Mission tab; make the Mission tab's middle a link to the other tab.

## Constraints that are not negotiable

- Terminal view is unchanged, byte for byte.
- One message field and one chat connection per page.
- The chat folder keeps its single mount file.
- No scroll library; scroll rules of the page shell hold.
- The operator decided the chat appears in both places.
