# Architecture Brief: frontend-delivery-performance

## The problem

The Command Center is a locally hosted web app that its operator also opens
from a phone and a tablet over HTTPS. Every visit downloads the whole client:
the first script is 2.1 MB, sent uncompressed and without cache headers, and it
contains the code of every screen. On a phone the app takes seconds to appear,
on every visit.

## What already exists here

- A Hono server that serves the built client directory with a static handler
  and an HTML fallback for client routes.
- A Vite build with hashed file names; three heavy parts (terminal, diagram
  renderer, markdown editor) already load on demand.
- An npm package that ships the built client directory as-is.
- A bloat check for source file sizes (not for bundle size).

## What would newly, permanently exist

- A build step that writes Brotli and gzip copies next to the built text files;
  the static handler then picks the copy the browser accepts. The step runs
  inside the bundler, so every way of building gets it.
- Cache headers by path: hashed files are kept for a year, the HTML shell is
  revalidated on every visit.
- Every screen except the first becomes its own on-demand file.
- A size check that fails when the first script exceeds 400,000 bytes gzip.
  Whoever adds code to the first screen keeps it under that number.
- A client rule: when a screen's file is gone after an update, the tab reloads
  itself once.

## Options on the table

- **A:** Precompress at build time, serve the copies from the static handler,
  split by route, enforce a size budget.
- **B:** Compress at request time in the server, split by route, no build step.
- **C:** Put a reverse proxy or CDN in front of the server for compression and
  caching; leave the app as it is.
- **D:** Only add compression and cache headers; do not split the client.
- **E:** Do nothing.

## Constraints that are not negotiable

- The app runs on the operator's own machine; there is no hosted service in
  front of it by default.
- No change to any screen's final rendered state in this step.
