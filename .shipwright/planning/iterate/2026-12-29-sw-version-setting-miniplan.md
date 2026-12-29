# Mini-plan: per-project Shipwright version

Run: iterate-2026-12-29-sw-version-setting (small feature)

- `ProjectSettings.shipwrightVersion?: "1.0" | "2.0"` (client type and server mirror). Absent means 1.0.
- `server/src/core/shipwright-version.ts`: value check, effective version, "is there an sw.py in the project root".
- `POST`/`PATCH /api/projects`: any other value is a 400. `GET /api/projects/:id/data-status` also says whether
  `sw.py` is there (used by the settings dialog only; no change to the project manager, which is size-ratcheted).
- Settings dialog: a version choice; the field is sent only when the operator changed it, so a 1.0 project's
  stored record does not change. A plain warning when 2.0 is selected and there is no `sw.py`.
