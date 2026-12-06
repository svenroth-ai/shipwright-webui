# Architecture Brief: show the intent report in the Ship's Log

## The problem
The Shipwright side now publishes a machine-readable first page of the project dashboard (grade line, capabilities, key scenarios) as a JSON file. The Command Center's Ship's Log shows none of it, so a user looking at a project's logbook cannot see which capabilities and scenarios a run touched or whether they are proven.

## What already exists here
- A server reader of the compliance dashboard markdown and its route (read-only observer).
- The Ship's Log Documents panel: curated rows that open a file viewer overlay.
- The logbook entry list, fed by run data with each run's affected requirements.
- Client-side verbatim mirrors of server wire types with a text drift guard.

## What would newly, permanently exist
One more read-only server reader and route for the new JSON file, a mirrored wire type, one dialog view, and a small label under logbook entries. Nothing is written, nothing runs on a schedule; the code that reads the file must keep pace with the report's version number.

## Options on the table
- **A:** A dedicated reader and route plus a custom dialog view opened from the Documents panel and from the entry labels.
- **B:** Show the JSON file as a plain document row in the existing viewer, with no custom view and no labels.
- **C:** Do nothing in the Command Center and leave the dashboard markdown as the only place to read it.

## Constraints that are not negotiable
The file's shape is owned by the Shipwright side and is additive; an unknown newer version must never crash the view. The webui spec file is frozen for this unit.