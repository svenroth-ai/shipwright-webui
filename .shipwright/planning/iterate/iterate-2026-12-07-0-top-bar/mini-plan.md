# Mini-plan: no white line at the top of the installed app (campaign mobile-app, unit 0)

## Cause (research, WebKit primary sources)

The installed home-screen app on iOS / iPadOS runs with the default status bar:
the page sits below the bar and the system paints the bar in the page's own
colour. The page's own colour is the `body` background, which is the light page
token. The title bar below it is dark. The result is a white bar.

- WebKit bug 317153 (Apple, June 2026): `black-translucent` "has been deprecated
  for multiple releases ... Please remove this key, and the status bar should
  automatically appear in the same color as the webpage."
- WebKit bugs 324438, 334553 (iOS 27): `black-translucent` draws a soft blur /
  white haze over the top of the page. The default style stays sharp.
- WebKit bug 325807 (iOS 27.0.1): `theme-color` is not a reliable lever in a
  home-screen app.
- WebKit bugs 260508, 316008: status-bar settings are read when the icon is
  added; an installed icon must be removed and added again.

## Change

1. `index.html`: declare `apple-mobile-web-app-status-bar-style` = `default`;
   `theme-color` = the title bar colour.
2. `manifest.json`: `theme_color` and `background_color` = the title bar colour.
3. `safe-area.css`: on touch (`pointer: coarse`) the root and body background are
   the title bar colour; the error screen outside the shell keeps a light ground.
4. `safe-area.css`: `.app-shell` reserves the top inset at every width (until now
   only the phone had a strip element). The strip element, its style and its
   JSX go away; the terminal-typing rule drops the padding instead.

## Not done

No service worker, install entry or splash (unit 11). No JavaScript user-agent
or standalone detection. Overlays that are not inside the shell are not touched.

## Tests

- Unit (source fences): status-bar declaration, one colour in all places, shell
  top padding, root colour on touch only.
- E2E on the isolated stack at 390, 820, 1180 touch with an emulated top inset:
  the painted strip is only the title bar colour, title bar and rail start below
  it, no page overflow; desktop 1440 unchanged.
- Only a real device shows the status bar itself.
