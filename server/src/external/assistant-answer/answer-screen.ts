/*
 * answer-screen.ts — what a watched session shows right now, from the pty's
 * headless mirror (`PtyManager.peekTerminalText`), for the answer route
 * (assistant-sessions WU 11; spike WU S verdicts, binding).
 *
 *   unavailable        no mirror text: nothing may be written blind
 *   trust_dialog       Claude Code's folder-trust dialog
 *   permission_prompt  a CLI permission prompt (one digit would approve a tool
 *                      the operator never saw; those stay with the operator)
 *   menu               a selection menu is open (the AskUserQuestion picker,
 *                      or any other numbered menu); `block` is the picker as
 *                      `extractTerminalPrompt` cuts it, when it is one
 *   busy               Claude Code is working ("esc to interrupt"): nothing
 *                      is typed into a turn in progress
 *   prompt             none of the above: the session's own input box;
 *                      `inputEmpty` only when its line is positively empty
 *                      (the glyph alone, or Claude Code's "Try ..." hint):
 *                      an old unsent draft must never be sent with an answer
 *
 * The cues are the ones WU 4A2's liveness uses (session-run.ts), so "waiting
 * for you" and "the route refuses" never disagree about a screen. A
 * permission cue counts only together with a menu marker: an assistant's own
 * text asking "Do you want to proceed?" is an ordinary prompt to answer.
 */
import { extractTerminalPrompt } from "../../core/terminal-prompt-detect.js";
import { MENU_MARKER, PERMISSION_CUES, TRUST_CUES, WAITING_TAIL_LINES } from "../assistant-start/session-run.js";

export type ScreenState =
  | { kind: "unavailable" }
  | { kind: "trust_dialog" }
  | { kind: "permission_prompt" }
  | { kind: "menu"; block: string | null }
  | { kind: "busy" }
  | { kind: "prompt"; inputEmpty: boolean };

const BOX = /^[\s│┃|]+|[\s│┃|]+$/g;
const PROMPT_LINE = /^(?:>|❯)(?=\s|$)(.*)$/;

const BOX_TOP = /^\s*[╭┌]/;
const BOX_BOTTOM = /^\s*[╰└]/;
/** Claude Code's other input modes (bash `!`, memory `#`): the box then shows that glyph, never an empty prompt. */
const MODE_LINE = /^(?:!|#)(?=\s|$)/;
/** What Claude Code prints under the box (shortcut hint, mode line): never part of a draft. */
const FOOTER_LINE = /^(?:\?|⏵|esc\b|ctrl[-+]|shift[-+])/i;
/** A row of only horizontal box-drawing glyphs: a rule under the prompt (some Claude Code layouts frame the input with rules, not corners). Never part of a draft. */
const RULE_LINE = /^[─━]{2,}$/;
export const NATIVE_FOOTER = "⏸ manual mode on · ? for shortcuts · ← for agents";
const trailingOk = (rows: string[]): boolean => rows.every((r) => r === "" || RULE_LINE.test(r) || FOOTER_LINE.test(r));
/** The dim placeholder is the whole row: `Try "..."` and nothing after the closing quote. */
const PLACEHOLDER = /^Try ".*"$/;

/** The index of the last element that passes `test`, or -1 (`findLastIndex` needs a newer lib than this project targets). */
const lastIndexWhere = <T>(items: T[], test: (item: T) => boolean): number => {
  for (let i = items.length - 1; i >= 0; i--) if (test(items[i])) return i;
  return -1;
};

/** One prompt row holds nothing typed: the glyph alone, or the whole-row placeholder. */
function promptRowEmpty(row: string): boolean {
  const m = PROMPT_LINE.exec(row);
  if (m === null) return false; // a mode glyph or anything else: not an empty prompt
  const rest = m[1].trim();
  return rest === "" || PLACEHOLDER.test(rest);
}

/**
 * The input box holds nothing typed. Anchored to the box: the lowest bordered box, whose FIRST row is the prompt glyph
 * (a bash or memory mode glyph is a draft) and whose other rows are all empty (a multi-line draft with an empty first
 * line is not). A screen with no border is read by its lowest glyph row, and only footer hints may follow it. No box
 * found: not visibly empty.
 */
function inputBoxEmpty(screen: string, managedResume: boolean): boolean {
  const lines = screen.split("\n");
  const bottom = lastIndexWhere(lines, (l) => BOX_BOTTOM.test(l));
  if (bottom >= 0) {
    const top = lastIndexWhere(lines.slice(0, bottom), (l) => BOX_TOP.test(l));
    if (top < 0) return false;
    const rows = lines.slice(top + 1, bottom).map((l) => l.replace(BOX, ""));
    // Only the lowest box counts if nothing but footer hints or rules lies below it (an empty box above a rule-framed draft is not the input).
    return rows.length > 0 && promptRowEmpty(rows[0]) && rows.slice(1).every((r) => r === "") && trailingOk(lines.slice(bottom + 1).map((l) => l.replace(BOX, "")));
  }
  const rows = lines.map((l) => l.replace(BOX, ""));
  const glyph = lastIndexWhere(rows, (r) => PROMPT_LINE.test(r) || MODE_LINE.test(r));
  if (glyph < 0 || !promptRowEmpty(rows[glyph])) return false;
  // Never treat the pause glyph alone as a footer or strip box edges from this check.
  const after = lines.slice(glyph + 1).map((l) => l.trim());
  if (
    lines[glyph].trim() === "❯" &&
    RULE_LINE.test(after[0] ?? "") &&
    ((after[1] === NATIVE_FOOTER && after.slice(2).every((l) => l === "")) ||
      // The managed resume status command leaves exactly one blank row.
      (managedResume && after[1] === "" && after[2] === "⏸ manual mode on · ← for agents" &&
        after.slice(3).every((l) => l === "")))
  ) return true;
  return trailingOk(rows.slice(glyph + 1));
}

export function readScreen(screen: string | null, managedResume = false): ScreenState {
  if (screen === null || screen.trim() === "") return { kind: "unavailable" };
  const tail = screen.split("\n").filter((l) => l.trim() !== "").slice(-WAITING_TAIL_LINES).join("\n");
  if (TRUST_CUES.some((re) => re.test(tail))) return { kind: "trust_dialog" };
  const menuMarker = MENU_MARKER.test(tail);
  if (menuMarker && PERMISSION_CUES.some((re) => re.test(tail))) return { kind: "permission_prompt" };
  const block = extractTerminalPrompt(screen);
  if (block !== null || menuMarker) return { kind: "menu", block };
  if (/esc to interrupt/i.test(tail)) return { kind: "busy" };
  return { kind: "prompt", inputEmpty: inputBoxEmpty(screen, managedResume) };
}

const squash = (s: string): string => s.replace(/\s+/g, " ").trim();
/** What may sit right before an option row's number in squashed picker text. */
const ROW_LEAD = new Set([" ", "❯", ">"]);

/**
 * The picker shows the pending question and option `n` with `label`: "n. label", as Claude Code
 * renders it. A label shown whole must end there ("Red" never matches "Redwood"); a long one may be
 * cut after its first 24 characters. The question's first 24 characters must be on screen too, so
 * a different picker with overlapping options never gets the digit.
 */
export function optionOnScreen(block: string, n: number, label: string, question: string): boolean {
  const full = squash(label);
  const head = full.slice(0, 24);
  const asked = squash(question).slice(0, 24);
  if (head === "" || asked === "") return false;
  const shown = squash(block);
  if (!shown.includes(asked)) return false;
  const mustEnd = full.length <= 24;
  // Plain string search, no RegExp built from the label: `shown` is squashed, so the row is "n. label".
  const needle = `${n}. ${head}`;
  for (let at = shown.indexOf(needle); at !== -1; at = shown.indexOf(needle, at + 1)) {
    const before = at === 0 ? "" : shown[at - 1];
    const after = shown[at + needle.length];
    if ((before === "" || ROW_LEAD.has(before)) && (!mustEnd || after === undefined || after === " ")) return true;
  }
  return false;
}

/**
 * The picker's highlight (`❯`) sits on a numbered option row 1..count, never on "Type something" or
 * "Chat about this" (a digit typed there becomes text in the operator's draft). No highlight: refused.
 */
export function focusOnOption(block: string, count: number): boolean {
  const m = /❯\s*(\d+)\./.exec(block);
  return m !== null && Number(m[1]) >= 1 && Number(m[1]) <= count;
}
