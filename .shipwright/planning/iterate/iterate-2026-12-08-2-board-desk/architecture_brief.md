# Architecture Brief: desktop task board layout

## The problem
On a wide screen the board's columns spread unevenly, pipeline and campaign cards take much height above
the board, and after choosing a project in a create menu a key press can open that menu over the form.

## What would newly, permanently exist
Nothing. This changes machinery that already exists: the board's styles, the lane strips and lane
preferences the phone and tablet already use, and the order in which a create menu closes and its
dialog opens (one small shared client hook).
