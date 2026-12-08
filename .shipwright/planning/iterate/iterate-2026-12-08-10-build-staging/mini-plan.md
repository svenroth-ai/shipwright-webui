# Mini-plan: a failed build gate leaves the served client untouched (unit 10)

## Problem
`vite build` rewrote `client/dist` first and ran the first-load budget and hash
checks afterwards. A failed gate during an update left the new client under the
old server, while the start script said the running server was not touched.

## Approach
1. The delivery plugin redirects the bundle to `<outDir>.staging` (emptied each
   build) and runs the existing gates there. Every `vite build` caller gets it.
2. Only a bundle that was written completely and passed every gate is promoted
   (`client/build/promote.mjs`), file by file, never by renaming the folder:
   a. add files that are new (content-hashed assets);
   b. switch `index.html` and its two compressed variants, atomic rename only;
   c. replace other changed files, delete files the new build no longer has,
      remove empty folders and the staging folder.
3. A failure in a or b is undone and fails the build ("not changed"). After b,
   nothing fails the build; leftovers are printed as warnings.
4. Windows: rename over an open file is refused (EPERM), so renames retry with
   backoff; for files other than the start page the open file is moved aside to
   a dot name first (allowed on Windows) and deleted.
5. Start scripts: the client-build failure message says that `client/dist` is
   unchanged (unless a [delivery] line says otherwise) and that `server/dist`
   was already rebuilt.

## Alternative considered
Renaming the whole folder (dist -> old, staging -> dist). Rejected: measured on
Windows, a folder with an open file inside cannot be renamed, and a process
that dies between the two renames leaves no client at all.

## Tests
- `client/build/promote.test.ts`: exact file set, open handles, start page
  complete after every step, undo on locked files, warnings after the switch.
- `client/build/staging.test.ts`: real vite builds (pass, gate fail, compile error).
- start script structural tests for the message.
- Manual proof on Windows with a throwaway server on a free port.

## Out of scope
UI, server routes, the deploy swapper, service worker.
