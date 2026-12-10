# Plain sessions use the existing runtime choice

Run ID: iterate-2026-12-10-plain-session-runtime

- Reuse the Runtime field in Plain Claude and in opted-in custom actions under Codextender. Hide the field when only one runtime is available. Reject an incompatible preset before save or launch.
- Configure two entries in one catalog, keeping the existing Claude action id for previously saved tasks. Each entry seeds its dialog from `runtime_default`. Persist the Codextender launch mechanism before first launch so rereading the store or changing global settings cannot switch to native Codex.
- Bind tests to FR-01.74. Verify the saved runtime for Plain Claude and both project presets in a browser; verify incompatible settings and reloading the stored launch mechanism in focused tests.
