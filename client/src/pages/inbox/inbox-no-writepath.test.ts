/*
 * THE INBOX FENCE (A19, FR-01.63, AC1) — proven as code, not as a promise.
 *
 * When Claude stops mid-run to ask, the Inbox SHOWS the question and offers a
 * "jump to the terminal" navigation. The operator types the reply THEMSELVES in
 * the task's embedded terminal. The Inbox writes NOTHING into a live session.
 *
 * This guard is the thing that stops a future "helpful" agent from adding a text
 * box / clickable option / send-button that writes bytes into a pty. It is a
 * grep-style source scan over the Inbox component tree (DECIDED BY SVEN,
 * 2026-07-14: ship the safe half, and only the safe half — the write-path is
 * deferred to triage trg-475219a0).
 *
 * It does NOT rest on an architecture-fence argument (TerminalKeyBar.tsx already
 * sends keystrokes into a live Claude TUI over the same writer frame — the real
 * rule-1 fence is about SPAWNING, not keystrokes). It rests on the honest
 * decision that the Inbox — a cross-task list that cannot see the TUI state —
 * must not blind-write into any session. So: no write surface in this tree.
 *
 * Prove it bites: add a `<textarea>` / `<input>` / `contentEditable` to any
 * Inbox card, or import a terminal-write hook, or call `socket.send` — this
 * test goes RED.
 *
 * FR-04.19 (2026-09-01) carved ONE deliberate, narrow exception into the first
 * assertion only: `InboxCard.LeadQuestion.tsx`'s `<textarea>`. A `lead_question`
 * is not a live Claude turn — there is no pty, no TUI, nothing this fence was
 * built to protect. Answering it PATCHes `poFeedback` over the ordinary REST
 * API, the same write surface the ("outside this tree") Edit Task dialog
 * already uses. The other three assertions (terminal-write imports,
 * socket.send/.write(), clipboard) still cover this file in full — a lead
 * card doing ANY of those would still turn this test red.
 *
 * A second exception of the same kind (iterate-2026-12-30-sw-inbox-actions):
 * `SwActionPanel.tsx`'s `<textarea>`. A Shipwright 2.0 question has no session
 * and no pty either; its answer goes over REST to `sw decide`.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const INBOX_DIR = path.dirname(fileURLToPath(import.meta.url));
// INBOX_DIR = client/src/pages/inbox → SRC = client/src
const SRC = path.resolve(INBOX_DIR, "..", "..");
// The Inbox surface is the inbox/ tree PLUS the page shell that hosts it.
const INBOX_PAGE = path.join(SRC, "pages", "InboxPage.tsx");

/** Strip block comments + whole-line `//` so our own prose (which names the
 *  forbidden tokens) never false-matches. */
function strip(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

/** Production Inbox source only — exclude *.test.* + __fixtures__ (those name
 *  the forbidden tokens in assertions on purpose). */
function inboxSourceFiles(): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      if (entry === "__fixtures__") continue;
      const p = path.join(dir, entry);
      if (statSync(p).isDirectory()) {
        walk(p);
        continue;
      }
      if (!/\.(ts|tsx)$/.test(entry)) continue;
      if (/\.test\.(ts|tsx)$/.test(entry)) continue;
      out.push(p);
    }
  };
  walk(path.join(SRC, "pages", "inbox"));
  out.push(INBOX_PAGE);
  // The row and the details moved out of this tree (the assistant page uses them too); the fence follows them.
  out.push(path.join(SRC, "components", "assistant-items", "AssistantItemRow.tsx"));
  out.push(path.join(SRC, "components", "assistant-items", "AssistantItemDialog.tsx"));
  out.push(path.join(SRC, "components", "common", "DetailParts.tsx"));
  return out;
}

const FILES = inboxSourceFiles();

// FR-04.19 — the one file allowed a `<textarea>` (only): a `lead_question`
// answer PATCHes `poFeedback` over REST, not a pty. Matched on the exact
// relative path, not basename, so no other file anywhere under the walked
// tree can inherit this by sharing a filename; an `<input>` or
// contentEditable in this SAME file is still forbidden — see file header.
const LEAD_ANSWER_FILE = path.join("pages", "inbox", "InboxCard.LeadQuestion.tsx");
const SW_ANSWER_FILE = path.join("pages", "inbox", "SwActionPanel.tsx");
const FILES_EXCLUDING_ANSWER_FIELDS = FILES.filter(
  (f) => ![LEAD_ANSWER_FILE, SW_ANSWER_FILE].includes(path.relative(SRC, f)),
);

function scan(re: RegExp, files: string[] = FILES): string[] {
  const hits: string[] = [];
  for (const f of files) {
    const text = strip(readFileSync(f, "utf8"));
    if (re.test(text)) hits.push(path.relative(SRC, f));
  }
  return hits;
}

// @covers FR-01.04
describe("Inbox fence — no control writes into a pty (AC1)", () => {
  it("has NO text input surface (input / textarea / contentEditable), except the FR-04.19 lead-answer field", () => {
    expect(scan(/<input[\s/>]/i), "Inbox rendered an <input>").toEqual([]);
    expect(
      scan(/<textarea[\s/>]/i, FILES_EXCLUDING_ANSWER_FIELDS),
      "Inbox rendered a <textarea> outside the two REST answer fields",
    ).toEqual([]);
    expect(
      scan(/contenteditable/i),
      "Inbox rendered a contentEditable surface",
    ).toEqual([]);
  });

  it("imports NO terminal-write / pty API", () => {
    expect(
      scan(/useTerminalSocket/),
      "Inbox imported the terminal socket hook",
    ).toEqual([]);
    expect(
      scan(/useAutoLaunch/),
      "Inbox imported the auto-launch (writes to pty) hook",
    ).toEqual([]);
    expect(
      scan(/TerminalKeyBar/),
      "Inbox imported the key-bar (writes keystrokes to pty)",
    ).toEqual([]);
    expect(
      scan(/useLaunchTask/),
      "Inbox still imports useLaunchTask — the clipboard CTA is dead weight, remove it",
    ).toEqual([]);
  });

  it("makes NO WebSocket send / pty.write call", () => {
    expect(scan(/\bsocket\.send\b/), "Inbox called socket.send").toEqual([]);
    expect(scan(/\.write\s*\(/), "Inbox called .write(...)").toEqual([]);
    expect(scan(/new WebSocket\b/), "Inbox opened a WebSocket").toEqual([]);
  });

  it("does NOT copy a command to the clipboard (the CTA navigates, not copies)", () => {
    expect(
      scan(/clipboard\.writeText/),
      "Inbox writes to the clipboard — the CTA must navigate, not copy",
    ).toEqual([]);
    expect(
      scan(/execCommand\(\s*['"]copy/),
      "Inbox uses execCommand('copy') — the CTA must navigate, not copy",
    ).toEqual([]);
  });

  // The ONE clipboard write on the Inbox is the row's "copy id" button
  // (shared TriageIdCopy, outside this scan): it copies a SESSION ID, never a
  // command. Pin that: the row is the only Inbox file using it, and it passes
  // nothing but a session id as the copied value.
  it("the only clipboard path is the row's copy-session-id button", () => {
    // reminders-webui W3: a reminder / parked-triage row has the same copy-id button; it copies
    // the entry's own id (rem-... / trg-...), never a command, never question text.
    expect(scan(/TriageIdCopy/).map((f) => path.basename(f)).sort()).toEqual(["InboxRow.tsx", "ReminderRow.tsx"]);
    const row = readFileSync(path.join(SRC, "pages", "inbox", "InboxRow.tsx"), "utf8");
    expect(row).not.toMatch(/copyValue/);
    // The session id its client resumes with: the Codex thread for a Codex task (`resumeSessionId`), else the uuid.
    expect(row).toMatch(/<TriageIdCopy[^>]*id=\{copyId\}/);
    expect(row).toMatch(/const sessionId = resumeSessionId\(task, sessionUuid\);/);
    expect(row).toMatch(/const copyId = model\.refId \? sessionUuid : sessionId;/);
    const rem = readFileSync(path.join(SRC, "pages", "inbox", "ReminderRow.tsx"), "utf8");
    expect(rem).not.toMatch(/copyValue/);
    expect(rem).toMatch(/<TriageIdCopy[^>]*id=\{model\.idText\}/);
  });
  // reminders-webui W3: the reminder forms (date / text inputs) deliberately live OUTSIDE this scanned tree, in
  // components/reminders/. They write over REST to the reminder tool, never to a pty. Pin that, so the move cannot hide a
  // terminal write: no terminal hooks, socket or .write() calls, no clipboard, no launcher in those files.
  it("the reminder form files (outside the scan) have no terminal-write path either", () => {
    for (const name of ["NewReminderDialog.tsx", "ReminderSnoozePanel.tsx"]) {
      const src = readFileSync(path.join(SRC, "components", "reminders", name), "utf8");
      expect(src, name).not.toMatch(/useTerminal|usePty|useLaunchTask|socket\.send|new WebSocket|\.write\s*\(|clipboard|buildCopyCommands/);
    }
  });
});
