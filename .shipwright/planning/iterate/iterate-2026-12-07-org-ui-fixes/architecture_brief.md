# Architecture Brief: org-ui-fixes

## The problem

Pages of the web app are loaded on demand. A page that relies on styling which only another page brings along
looks broken when opened directly, and nothing notices until a person does. Two further screens have controls a
person cannot read.

## What already exists here

- One global stylesheet entry (`index.css`) with every shared stylesheet; a few stylesheets imported by single pages.
- Source-reading guard tests under `client/src/test/` (scroll rules, modal bodies, CTA styling, docs sync).
- Playwright end-to-end and visual-baseline specs.

## What would newly, permanently exist

A unit test that reads the router, the import graph and the stylesheets and fails when a page uses styling it
does not itself bring. It runs with the ordinary test suite; whoever changes a page or stylesheet keeps it green.
The two readability fixes add nothing permanent.

## Options on the table

- **A:** a static test over import graph and stylesheet selectors.
- **B:** make every page stylesheet global, so the class of mistake cannot occur.
- **C:** an end-to-end test that opens every route directly and compares layout.
- **D:** do nothing beyond fixing the one page.

## Constraints that are not negotiable

The app stays split per page (delivery performance requirement).
