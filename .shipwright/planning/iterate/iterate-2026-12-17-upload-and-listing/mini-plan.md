# Mini-plan: upload-and-listing

1. Upload: in `upload.ts`, after the JSON object guard, refuse an integer `schemaVersion` > `ACTIONS_SCHEMA_VERSION` with 400 `unsupported_schema_version` before any write; keep the fail-soft warn for missing/malformed. Client `formatUploadError` shows the server message.
2. Listing: new `core/request-locality.ts` (`isRemoteRequest`: non-loopback peer, unknown peer, or proxy header). `/tree` withholds ignored entries (and the children of an ignored folder) for a remote caller unless `includeIgnored=1`, adding `ignoredOmitted: true`.
3. Client: `fetchProjectTree` takes `includeIgnored`; `useHideIgnored` exposes `explicitShow`; `FolderTree` sends the option only after an explicit show, refetches on change, and shows the toggle off when the server omitted entries.
4. Spec: FR-01.27 and FR-01.19 (folded to FR-01.02) criteria with Given/When/Then. Docs: architecture note, changelog drop, ADR drop.
5. Tests: failing-first server and client tests (listed in the spec); existing tree tests get a loopback peer.
6. Alternative: filter at the client only. Rejected: the API itself would still hand the names to any remote caller, and the audit question is about what is listed.

## Revised after the reviews
- Upload: refuse a present schemaVersion that is not an integer 1..max (`unsupported_schema_version` newer / `invalid_schema_version` malformed); missing is not refused by this check.
- Classifier: local = loopback or own interface address and no proxy evidence; forwarded hops evaluated (a loopback hop stays local, so the Vite dev proxy with `xfwd:true` keeps a local browser local); Via and similar markers = remote.
- Remote default also withholds nested `.gitignore` / `.git/info/exclude` matches (`core/nested-ignore.ts`) and `.env*` files (not templates); `ignoredOmitted` only when something was withheld; subPrefix from the guarded absolute path.
- Client: generation guard against stale responses.
- Declined: gating `includeIgnored=1` to local callers (would remove the explicit way the unit requires).
