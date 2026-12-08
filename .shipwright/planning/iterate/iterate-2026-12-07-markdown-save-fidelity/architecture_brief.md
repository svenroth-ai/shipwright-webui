# Architecture brief

## Problem

A rich-text markdown editor saves the whole document through its own serializer. Parts the
user never touched come back reformatted or are dropped.

## Options

1. Do nothing: rely on the existing pre-save diff.
2. Offer the plain-text surface for project markdown files too.
3. Merge at block level after serialization (original, serialization at load, serialization
   now) and keep original bytes for unchanged blocks, with a re-parse equality gate.
4. Line-level three-way merge of the same three texts.
5. Carry source positions on editor nodes and write unchanged nodes from source.

## Proposed

Option 3.

## What becomes permanent

Two or three small client modules (block segmentation, block merge, wiring). No new
dependency, no server change, no new file format, no stored state.
