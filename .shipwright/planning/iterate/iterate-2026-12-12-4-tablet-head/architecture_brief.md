# Architecture brief: narrow touch tablet

## The problem
A tablet title bar wraps repeatedly at one width. The narrow columns leave task titles hard to scan, while the wide tablet and desktop layouts are satisfactory.

## What would newly, permanently exist
No standing mechanism. Existing shell layout, filter sheets and board navigation change locally.

## Options on the table
- Reuse the sheets with an explicit single-row narrow touch toolbar, and reuse the phone's gesture on the existing rail.
- Keep the visible toolbar controls and improve the width measurement.
- Keep the current experience.

## Constraints that are not negotiable
Keep every action reachable, do not change desktop baselines, and do not emulate system browser chrome in the app.
