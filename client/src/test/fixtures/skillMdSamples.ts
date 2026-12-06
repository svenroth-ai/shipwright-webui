/*
 * Real-shaped SKILL.md files for the byte-fidelity tests (FR-01.81). Invented
 * content; the shapes are the ones the rich-text editor rewrites or drops.
 */
const HEAD = [
  "---",
  "name: content-planner",
  'description: "Plans the week: topics, dates, owners. Trigger: plan, Wochenplan."',
  "allowed-tools: Read, Grep",
  "---",
  "",
].join("\n");

const BODY = [
  "# Content planner",
  "",
  "A paragraph that is",
  "hard wrapped over two lines, with a_b_c, 2 * 3, [x] and <id>.",
  "",
  "<!-- keep: the operator's note -->",
  "",
  "<instructions>",
  "Read the <example>backlog</example> first.",
  "</instructions>",
  "",
  "| Step   | Owner |",
  "|:-------|------:|",
  "| draft  |    me |",
  "",
  "```bash",
  "uv run plan.py --week 1",
  "```",
  "",
  "~~~python",
  "x = 1",
  "~~~",
  "",
  "1. one",
  "   * sub a",
  "     + sub sub",
  "2. two\t ",
  "",
  "Trailing spaces  ",
  "end.",
  "",
].join("\n");

const LF = `${HEAD}\n${BODY}`;

export const SKILL_MD_SAMPLES: Record<string, string> = {
  lf: LF,
  crlf: LF.replace(/\n/g, "\r\n"),
  bomCrlf: `﻿${LF.replace(/\n/g, "\r\n")}`,
  mixed: LF.replace("# Content planner\n", "# Content planner\r\n").replace("2. two\t \n", "2. two\t \r\n"),
  noTrailingNewline: LF.replace(/\n$/, ""),
  twoTrailingNewlines: `${LF}\n\n`,
  loneCr: LF.replace(/\n/g, "\r"),
};
