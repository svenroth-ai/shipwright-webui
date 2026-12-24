# Architecture Brief: the chat shows the pictures Claude sends and reads

## The problem

When Claude sends the user a screenshot or a diagram in a chat, the Command Center's chat shows only a line saying that a step ran; the user has to open the phone app to see the picture. The same holds for a picture a step returned (a screenshot Claude read): the chat shows the word "[image]". This happens several times in most longer working sessions. About four of ten sent pictures lie outside the project folder, in a scratch folder.

## What already exists here

- A route that gives out the pictures the USER pasted into a chat, from one folder per project, with a folder guard, a size limit, a check of the file's first bytes and fixed answer headers.
- A viewer in the chat that opens a picture large.
- The chat's item list, built live from Claude Code's output and rebuilt from Claude Code's session log after a restart; tool results carry text only.
- A request guard for the chat's routes (origin and fetch-site checks; picture requests carry no origin).

## What would newly, permanently exist

- A way for the browser to get a picture file that Claude named, which may lie anywhere on the machine the Command Center runs on. Something must decide, on every request and from now on, which files may be given out.
- A way for the browser to get a picture that arrived inside a step's result. Something must hold or find those bytes for as long as the chat can show them.

## Options on the table

- **A:** The server keeps, in memory and per task, a list of the files this conversation's own file-send steps named, under opaque keys; the browser asks by key; the file is read from disk on request under a size limit and a first-bytes check. Returned pictures are kept in a size-bounded memory store and asked for by key.
- **B:** The server copies each sent picture into the project's existing paste folder when it sees the step, and the existing route serves it. Returned pictures are written there as well.
- **C:** The picture bytes travel inside the chat's own live connection, as part of the item; no new route.
- **D:** Only pictures inside the project folder are shown, through the existing file viewer's guard; others stay a step line.
- **E:** Do nothing; the phone app remains the place to see pictures.

## Constraints that are not negotiable

- The operator decided that a sent picture outside the project folder may be shown, limited to the exact files this conversation's own file-send steps name, pictures only, with the size limit and type check of pasted pictures.
- Claude Code's session logs are read only.
- The Command Center is reached by phones over a private network; a conversation can hold dozens of pictures.
