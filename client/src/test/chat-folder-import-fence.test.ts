/*
 * Fence: nothing outside client/src/components/chat/ imports from it, except the explicitly authorised mount files
 * (FR-01.86, E-13, DO-NOT #3). The message field and the chat- test ids live only inside that
 * folder, mounted only for a task shown as a chat, an operator-owned skill creator or a scoped assistant conversation, including focus and learning-review consultation.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const MOUNT_FILES = [
  join("components", "external", "TaskCenterPane.tsx"),
  join("components", "wizard", "AssistantWizard", "CreatorChat.tsx"),
  join("pages", "AssistantChatPage.tsx"),
  join("components", "org", "assistant", "AssistantAdviceChat.tsx"),
];

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(full);
  }
  return out;
}

export function importsFromChatFolder(source: string): boolean {
  return source.split("\n").some((line) => {
    const t = line.trim();
    return (t.startsWith("import ") || t.startsWith("export ") || t.includes("import(")) && (t.includes("/components/chat/") || t.includes("/chat/Chat") || t.includes("components/chat\"") || t.includes("../chat/") || t.includes("./chat/"));
  });
}

describe("chat folder import fence", () => {
  // @covers FR-01.86
  it("no file outside components/chat/ imports from it but the authorised mount files", () => {
    const offenders = walk(SRC)
      .map((f) => relative(SRC, f))
      .filter((rel) => !rel.startsWith(`components${sep}chat${sep}`) && !MOUNT_FILES.includes(rel) && !rel.endsWith(".test.ts") && !rel.endsWith(".test.tsx"))
      .filter((rel) => importsFromChatFolder(readFileSync(join(SRC, rel), "utf-8")));
    expect(offenders).toEqual([]);
  });

  // @covers FR-01.86
  it("the walk above covers the view switch files by glob: ViewRow.tsx and useTaskView.ts are inspected and clean", () => {
    const walked = walk(SRC).map((f) => relative(SRC, f));
    for (const rel of [join("components", "external", "mission", "ViewRow.tsx"), join("hooks", "useTaskView.ts")]) {
      expect(walked).toContain(rel);
      expect(importsFromChatFolder(readFileSync(join(SRC, rel), "utf-8"))).toBe(false);
    }
  });

  // @covers FR-01.86
  it("the detector sees an import of the folder and ignores an unrelated one", () => {
    expect(importsFromChatFolder('import { ChatPane } from "../chat/ChatPane";')).toBe(true);
    expect(importsFromChatFolder('const x = lazy(() => import("../components/chat/ChatPane"));')).toBe(true);
    expect(importsFromChatFolder('import { a } from "../components/external/mission/MissionChat";')).toBe(false);
  });

  // @covers FR-01.86
  it.each(MOUNT_FILES)("the authorised mount %s imports only ChatPane from the chat folder", file => {
    const source = readFileSync(join(SRC, file), "utf-8");
    const chatImports = source.split("\n").filter(importsFromChatFolder);
    expect(chatImports).toHaveLength(1);
    expect(chatImports[0]?.trim()).toBe(file === MOUNT_FILES[0]
      ? 'const ChatPane = lazy(() => import("../chat/ChatPane").then((m) => ({ default: m.ChatPane })));'
      : file === MOUNT_FILES[1] || file === MOUNT_FILES[3]
        ? 'import { ChatPane } from "../../chat/ChatPane";'
        : 'import { ChatPane } from "../components/chat/ChatPane";');
  });
});
