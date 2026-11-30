# Architecture Brief: b1-bridge-read

## The problem

The Command Center's Organization pages show the operator's AI assistants. Leadwright,
which owns those assistants, now keeps them all in one state file of its own and no
longer maintains the older organization chart file the pages read, so the pages show
nothing or stale data. The pages also show Leadwright features to operators who have
not set Leadwright up at all.

## What already exists here

- A read-only server route family over the leads directory (chart, roster, last-night
  inventory, threads), plus a browser-facing proxy that shares its logic.
- A one-hook client presence signal that hides the Org entries when the chart is
  missing and keeps them (with an error) when it is broken.
- Vendored copies of Leadwright's published JSON schemas with a drift test against a
  Leadwright checkout.
- A legacy lead-setup wizard that writes the old chart file (being frozen and replaced
  by later units).

## What would newly, permanently exist

One server reader for Leadwright's state file that validates it against the vendored
schema and keeps the parsed result in memory until the file changes, plus a small
in-repo JSON-schema validator it uses. Kept correct by the drift test (schema) and by
the reader refusing a schema it cannot fully validate.

## Options on the table

- **A:** Read the new state file through one cached, schema-validated reader and point
  every Org reader and the presence signal at it.
- **B:** Read the new state file ad hoc in each Org reader, without a schema check.
- **C:** Validate with an off-the-shelf JSON-schema library instead of an in-repo subset.
- **D:** Ask Leadwright to keep writing the old chart file alongside its state file.
- **E:** Do nothing (pages stay empty until the wizard replacement lands).

## Constraints that are not negotiable

- Leadwright's files are written only by Leadwright (and later only through its CLI);
  this repo only reads them.
- Leadwright's published schema is the contract; a mismatch must fail a test.
- A broken or unreadable state file must never read as "Leadwright not set up".
