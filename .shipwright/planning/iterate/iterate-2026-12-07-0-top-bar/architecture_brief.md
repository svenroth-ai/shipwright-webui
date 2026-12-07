# Architecture Brief: no white bar above the installed home-screen app

## The problem
A web app added to the home screen of an iPhone or iPad shows a white bar at the
top, above its dark title bar. The owner sees it on every launch.

## What would newly, permanently exist
Nothing. This changes machinery that already exists: page head declarations, the
web manifest colours and the safe-area stylesheet.

## Options on the table
- **A:** Keep the system status bar and make the colour of the page behind the app match the title bar.
- **B:** Draw the page under a translucent status bar and pad the content.
- **C:** Do nothing.

## Constraints that are not negotiable
No service worker, no install entry, no splash screen in this change. The
desktop layout must not change.
