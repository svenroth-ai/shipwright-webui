# Architecture Brief: map requirements to capabilities and scenarios

## The problem

The product's confirmed intent (capabilities, key scenarios) is not connected to its requirement list, so nobody can tell which requirement serves which capability or whether a key scenario is covered.

## What already exists here

- `intent.md` with eight capabilities and seventeen key scenarios, human-owned.
- The requirement tables in `spec.md`.
- The Shipwright framework already reads an optional `Capability` column and a `## Scenario paths` table and audits both (advisory).

## What would newly, permanently exist

No new code, job or gate. One more column in the requirement tables and one short table in `spec.md`; whoever adds a requirement fills the column, and the existing advisory audit reports omissions.

## Options on the table

- **A:** fill the column and the scenario table.
- **B:** keep the mapping in a separate file.
- **C:** do nothing.

## Constraints that are not negotiable

`intent.md` is not edited. The column and table formats are the ones the framework already parses.
