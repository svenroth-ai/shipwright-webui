/*
 * The fence for the assistant items' actions (assistant-sessions WU 14D,
 * AS-19: "Inbox and page never write into a session; inbox-no-writepath
 * stays"). The actions live OUTSIDE the Inbox tree that
 * `pages/inbox/inbox-no-writepath.test.ts` scans (that test stays as it is),
 * because Decline's reason field is a <textarea>: it goes to Leadwright over
 * REST (`POST /api/org/items/:id/decline`), never to a pty. So this folder,
 * and the assistant page section that hosts the actions, are pinned here the
 * same way: no terminal hook, no socket, no `.write(`, no clipboard, no
 * launcher. Discuss may only navigate (`buildTaskTerminalDeepLink`).
 *
 * Prove it bites: import `useTerminalSocket` into AssistantItemActions.tsx, or
 * call `navigator.clipboard.writeText` there — this test goes red.
 */
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.resolve(HERE, "..", "..");

function strip(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

const FILES = [
  ...readdirSync(HERE)
    .filter((f) => /\.(ts|tsx)$/.test(f) && !/\.test\.(ts|tsx)$/.test(f))
    .map((f) => path.join(HERE, f)),
  path.join(SRC, "components", "org", "assistant", "AssistantSections.tsx"),
];

const FORBIDDEN = /useTerminal|usePty|useAutoLaunch|TerminalKeyBar|useLaunchTask|socket\.send|new WebSocket|\.write\s*\(|clipboard|execCommand|buildCopyCommands|\/api\/terminal/;

describe("assistant item actions — no write path into a session (WU 14D)", () => {
  // @covers FR-01.71
  it("the action files and the page section that hosts them have no terminal, socket, clipboard or launcher path", () => {
    expect(FILES.length).toBeGreaterThanOrEqual(4);
    for (const file of FILES) {
      expect(strip(readFileSync(file, "utf8")), path.relative(SRC, file)).not.toMatch(FORBIDDEN);
    }
  });

  // @covers FR-01.71
  it("Discuss navigates through the one deep-link builder and nothing else", () => {
    const src = strip(readFileSync(path.join(HERE, "AssistantItemActions.tsx"), "utf8"));
    expect(src).toMatch(/navigate\(buildTaskTerminalDeepLink\(item\.sessionTaskId\)\)/);
    expect(src.match(/navigate\(/g)).toHaveLength(1);
  });
});
