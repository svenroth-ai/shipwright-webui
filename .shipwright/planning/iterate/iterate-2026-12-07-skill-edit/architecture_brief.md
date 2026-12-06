# Architecture brief: edit an assistant's SKILL.md from the Command Center

## Problem
The operator can only read an assistant's SKILL.md on the assistant page. Leadwright now has an operator command that
replaces that file (`skill write`, with a content hash as precondition). The operator wants to edit it in the browser,
reusing the Command Center's existing markdown editor dialog.

## Facts
- The existing editor is rich text (markdown parsed into a document and serialized back). On SKILL.md-shaped input it
  drops HTML comments and XML-like tags and rewraps lines; 5 of 29 local skill files survived a load/serialize round
  trip byte-identically.
- SKILL.md must survive a round trip byte for byte unless the operator changed it.
- Writes that need Leadwright's operator secret already go through one guarded server path.

## Options
- A. Same editor dialog (diff, save, conflict flow) with a load/save adapter; SKILL.md is edited in a plain-text
  surface inside it. One new server route proxying `skill write`.
- B. Same dialog, rich text when the file round-trips identically on load, plain text otherwise.
- C. Do not edit in the browser; open the file in the operator's local editor.

## Chosen
A.

## Permanent additions
One operator route (`POST /api/org/leads/:id/skill/write`), a source adapter on the editor dialog, a plain-text surface.
