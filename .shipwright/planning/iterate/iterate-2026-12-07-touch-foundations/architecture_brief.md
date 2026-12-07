# Architecture Brief: touch foundations

## The problem
On phone and tablet the Command Center zooms on input focus, shows text below 12px, puts content
under the notch in landscape, and has controls too small to hit.

## What would newly, permanently exist
Nothing new that runs. This changes stylesheets, design tokens and class names, and tightens the
existing type-scale test so sizes below 12px fail the build.
