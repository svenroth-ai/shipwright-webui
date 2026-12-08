# Status bar of the installed app takes the page colour

Run-ID: iterate-2026-12-07-0-top-bar. Campaign mobile-app, unit 0 (FR-01.38).

## Cause

An installed home-screen app on iOS / iPadOS runs with the opaque default status
bar and the system paints that bar in the page's own colour. The page background
was the light page token; the title bar below it is dark. WebKit sources (bug
tracker, bugs.webkit.org):

- 317153 (Apple engineer): `black-translucent` is deprecated; without it "the
  status bar should automatically appear in the same color as the webpage".
- 324438, 334553: iOS 27 blurs / hazes the top of the page under
  `black-translucent`; the default style is sharp.
- 325807: `theme-color` is not a reliable lever in a home-screen app.
- 260508, 316008: the settings are read when the icon is added.

That the `body` colour is what the system samples in this app is a conclusion
from these reports. Only the owner's device check confirms it.

## Decision

Declare `default`; give the page behind the app the title bar's colour on
`(pointer: coarse), (display-mode: standalone)`; align `theme-color` and both
manifest colours; reserve the top safe area on the shell at every width.

## Internal Architecture Review

Verdict approve. Option "keep the system status bar" preferred. Asked for:
remove and re-add the icon before the device check (adopted), colour fence
across files (adopted), light/dark appearance (the app chrome has one fixed
colour, nothing to follow).

## Internal Plan Review

| Finding | Disposition |
|---|---|
| status-bar text must stay readable | in the device check |
| emulated inset does not test the cause | accepted: result separates proven / device-only; body colour asserted in E2E |
| two tokens for one colour | rejected: fenced equal by a unit test |
| desktop browser chrome takes the new theme colour | accepted as intended |
| pre-shell screens on a dark ground | error screen covered; the loading placeholder has no text |
| trackpad iPad may report a fine pointer | accepted-and-fixed: `display-mode: standalone` added |

## External Plan Review (GLM approve, second reviewer revise)

| Finding | Disposition |
|---|---|
| cause is a hypothesis until a device confirms it | accepted: stated above |
| gate on standalone, not only coarse pointer | accepted-and-fixed |
| leave manifest colours alone | rejected: the old value was the retired warm brown |
| check iPad full screen and in a resized window | in the device check |
| re-add the icon before testing; no jammed content | in the device check |
| visual review gate missing from the plan | run as brief section 9 |

## Architecture Review (external)

Both approve. One reviewer preferred drawing under a translucent bar; rejected
on the WebKit deprecation and the iOS 27 blur. The other preferred colour
matching, which is what was built.

## External Code Review (both revise)

| Finding | Disposition |
|---|---|
| visual review and device evidence not in the diff | rejected: kept outside git by the brief; device check is a user AC |
| other users of the removed strip class | checked: none |
| dark page background also in touch browser tabs | rejected: intended, the shell covers it and Safari tints its bar from it |
| one vacuous E2E assertion | accepted-and-fixed |
| manifest `background_color` touches the splash | rejected: colour correction, no splash added; unit 11 owns the splash |
| terminal typing cleared the inset on tablets | accepted-and-fixed: phone only, E2E added |
| no browser test for standalone mode | rejected: Chromium does not emulate display-mode (probed) |

## Self-Review

All eight items pass (`self-review-payload.json` in the run directory).

## Confidence Calibration

- Boundaries: head meta and web manifest (read by the browser), stylesheet.
- Probes: built CSS keeps the media-query list (no finding); built start page and
  served manifest carry the new values (no finding); error screen outside the
  shell is light with dark text on touch (no finding); terminal-typing padding
  and overflow (no finding); display-mode emulation does not work in Chromium
  (limit, not a defect). Asymptote reached.
- Not probed: the native status bar, status text colour, iPad window controls.
