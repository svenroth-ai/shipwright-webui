# Architecture Brief: phone layout for Settings, Diagnostics and More

## The problem
On a phone the Settings page is one very long column of seven cards with controls squeezed
beside their explanations, and the two neighbouring screens use desktop proportions. A crash
in the app shell shows an unreadable error on touch devices.

## What would newly, permanently exist
Nothing beyond one client-side address per settings card (the same page component showing one
card at phone width) and a stylesheet for these three screens. No server, data, job or gate change.

## Options on the table
- A: do nothing.
- B: one client address per card, same page component.
- C: the same single page with collapsible cards at phone width.
- D: sheets (slide-up panels) that hold one card each.
