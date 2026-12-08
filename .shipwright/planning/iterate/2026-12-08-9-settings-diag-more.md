# Iterate: Settings, Diagnostics and More on the phone

- **Run ID:** iterate-2026-12-08-9-settings-diag-more
- **Campaign:** mobile-app, unit 9 (`settings-diag-more`)
- **Intent:** CHANGE
- **Complexity:** medium
- **Brief:** `.shipwright/planning/campaigns/2026-12-07-mobile-app-BRIEF.md` (sections 2-5, 7-9)

## Goal

Settings, Diagnostics and More follow the signed-off prototype on the phone. The
desktop keeps today's arrangement; only the unit-named changes apply there.

## Acceptance Criteria

- [x] At 390 px in Settings every control's top is below its help text's bottom.
- [x] No Settings input is below 16 px on touch.
- [x] Every Settings card of the desktop page can be opened at 390 px and left again with Back.
- [x] Task states are rows with hairlines inside one card; the colour dot shows the chosen colour.
- [x] Diagnostics and More have a phone layout; no horizontal overflow, 44 px targets, 12 px text.
- [x] The root route has an error element, so a crash in the shell shows the readable error screen.
- [x] The visual review of brief section 9 returns PASS.

## Spec Impact
- **Classification:** modify
- **MODIFY** (existing FR changed): FR-01.38 - phone layout of Settings, Diagnostics and More.

## Out of Scope

- No new server route and no new API field.
- The prototype's left section navigation on wide screens (desktop keeps today's arrangement).
- "Install as app" row (unit 11), the prototype's "Prototype" switches, picker sheets for
  select fields (native select stays).

## Design Notes

- Phone Settings: `/settings` lists the groups, `/settings/:section` shows one card.
- Cards stay the same components at every width; only the order of control and help text
  and the row wrapping differ on the phone.
- The list rows of Settings and More are one shared component.
- On touch, on/off settings are the native tick box drawn as a switch (`styles/switch.css`)
  and the default runtime is the shared segmented control; a mouse keeps today's controls.

## Affected Boundaries

n/a - no serialized format changes; client rendering only.

## Verification (medium+)

Playwright on the isolated stack (`client/e2e/flows/117-settings-diag-more.spec.ts`) at
390x844 touch, 820x1180 touch and 1440x900 mouse.
