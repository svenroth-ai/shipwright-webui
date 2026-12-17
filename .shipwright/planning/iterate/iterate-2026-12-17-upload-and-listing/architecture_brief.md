# Architecture brief: upload-and-listing

Need: a remote caller must not get gitignored file names (for example `.env`) by default; the app has no per-request notion of remote and no authentication.

Options (no verdicts given):
A. Add one server-side classifier (non-loopback peer, unknown peer or proxy header = remote) and let `/tree` withhold ignored entries for remote callers unless `?includeIgnored=1`; the client sends the option only after the user switches "Show ignored entries" on.
B. Change the client default to hide ignored entries for everyone (no server change).
C. Gate every project read route (`/tree`, `/file`, `/files/exist`) on `.gitignore` for remote callers.
D. Do nothing (document that the listing is advisory).

Chosen: A. Permanent additions: one core module `request-locality.ts`; one query option; one response field; the localStorage value `false` now also means "explicit show".
