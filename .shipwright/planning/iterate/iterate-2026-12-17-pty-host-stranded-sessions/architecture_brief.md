# Architecture Brief: stranded sessions in the opt-in PTY host

## The problem
With the PTY host in keep mode, embedded terminals survive a server restart. When a restarted server cannot reach the host (a version difference, host unusable at boot, link lost), the user's Resume starts a normal terminal beside the still-running one, so two Claude processes work on the same session until a 6 h timeout.

## What would newly, permanently exist
- A persisted list of the task keys the host holds (one small file in the data dir, written before each keyed spawn).
- A protocol change: the answer to an unsupported handshake becomes distinguishable from a wrong password, and host and server each speak a list of protocol versions.
- A guard in the server that refuses a second terminal for a key that may still run, in every creation path, and an on-demand check that takes a held session over when its task is opened.

## Options
1. Do nothing: keep the in-process fallback and the 6 h timeout.
2. Persist the hosted keys, refuse a second terminal for them, version-tolerant handshake (the proposal).
3. A server-side kill of old sessions found at boot, followed by a normal start.
4. Make the host the single owner of "one session per key" and have the server always ask it, with no server-side file.
5. Only a clear warning in the UI, no refusal.

## Constraints
Single-user local tool, opt-in feature, no migration of persisted data, Windows and macOS.
