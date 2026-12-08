# Architecture brief: Task Detail on phone and tablet

## Problem
On a phone the task page stacks two levels of tabs and hides information; on a tablet the terminal can get narrower than 480px.

## What would be permanent
No new service, route, data field, file format or dependency. A few client components and one stylesheet; one extra URL parameter value (`pane=mission`) next to the existing `pane=terminal`.

## Options
A. Do nothing.
B. Restyle the existing two-level tabs and column widths with CSS only.
C. One flat phone tab row over the always-mounted terminal shell, plus a width-driven tablet column rule.
D. A separate phone page for a task, with its own route.
