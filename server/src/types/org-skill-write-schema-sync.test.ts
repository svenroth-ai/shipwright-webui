/*
 * org-skill-write-schema-sync.test.ts — drift guard between the SKILL.md save's
 * server-canonical types (`org-skill-write.ts`) and their verbatim client
 * mirror (`client/src/lib/skillMdApi.ts`), CLAUDE.md DO-NOT #7 (FR-01.81).
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const SERVER_PATH = resolve(__dirname, "org-skill-write.ts");
const CLIENT_PATH = resolve(__dirname, "..", "..", "..", "client", "src", "lib", "skillMdApi.ts");

/** `name: type` for every field of `interface Name { ... }` (flat bodies only). */
function interfaceShape(filePath: string, name: string): Record<string, string> {
  const raw = readFileSync(filePath, "utf-8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  const m = new RegExp(`interface ${name} \\{([^}]*)\\}`).exec(raw);
  if (!m) throw new Error(`interface ${name} not found in ${filePath}`);
  const shape: Record<string, string> = {};
  for (const def of m[1].split(";")) {
    const field = /^\s*([A-Za-z_][A-Za-z0-9_]*\??)\s*:\s*([\s\S]+?)\s*$/.exec(def);
    if (field) shape[field[1]] = field[2].replace(/\s+/g, " ");
  }
  return shape;
}

describe("org-skill-write schema sync", () => {
  // @covers FR-01.81
  it.each(["SkillWriteWarningView", "SkillCheckFindingView", "SkillWriteCheckView", "SkillWriteView", "SkillMdCurrentView"])(
    "%s: server canonical and client mirror declare the same fields with the same types",
    (name) => {
      const server = interfaceShape(SERVER_PATH, name);
      expect(Object.keys(server).length).toBeGreaterThan(0);
      expect(interfaceShape(CLIENT_PATH, name)).toEqual(server);
    },
  );
});
