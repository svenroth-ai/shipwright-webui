# Architecture Brief: installable app with an offline start page

## The problem
The web app of a local tool should install on a phone, tablet and computer and open its start page when the network is off, without ever keeping user data or API answers on the device.

## What would newly, permanently exist
A generated service worker file in every build, a small switch in the server's static delivery that can swap it for a self-removing one, and install entries in two screens.

## Options
1. Do nothing: keep the manifest only; no offline start page, no install entry.
2. A hand-written worker that stores only the build's versioned files and the start page, with a kill switch.
3. A plugin (workbox) with runtime caching defaults.
