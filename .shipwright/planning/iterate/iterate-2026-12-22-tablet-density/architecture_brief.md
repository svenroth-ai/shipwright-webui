# Architecture Brief: tablet density

## The problem
On a touch tablet every control of the Command Center is drawn at phone touch size (44 pixels), so pills, tabs, switches and file tree rows take far more room than on a computer and less content fits on the screen.

## What would newly, permanently exist
Nothing. This changes machinery that already exists: the touch stylesheet gains a tablet scope that draws controls smaller while keeping a 44 pixel touch area, and the page's viewport setting is adjusted at runtime on Apple touch devices so a 14 pixel message field does not zoom on focus.
