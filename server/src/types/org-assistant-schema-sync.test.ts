/*
 * org-assistant-schema-sync.test.ts — drift guard between the assistant
 * page's server-canonical types (`org-assistant.ts`) and their verbatim
 * client mirror (`client/src/lib/assistantApi.ts`), CLAUDE.md DO-NOT #7
 * (assistant-sessions WU 14B). Every type there is a flat interface, so this
 * compares each field's name AND its declared type text (comments and
 * whitespace stripped), which catches a renamed field and a widened or
 * narrowed one alike.
 *
 * Falsified locally before being declared done: change `budgetUsd` to
 * `number` in the client mirror, confirm this test goes red, then restore.
 */

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const SERVER_PATH = resolve(__dirname, "org-assistant.ts");
const CLIENT_PATH = resolve(__dirname, "..", "..", "..", "client", "src", "lib", "assistantApi.ts");

function stripComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
}

/** `name: type` for every field of `interface Name { ... }` (flat bodies only). */
function interfaceShape(filePath: string, name: string): Record<string, string> {
  const raw = stripComments(readFileSync(filePath, "utf-8"));
  const m = new RegExp(`interface ${name} \\{([^}]*)\\}`).exec(raw);
  if (!m) throw new Error(`interface ${name} not found in ${filePath}`);
  const shape: Record<string, string> = {};
  for (const def of m[1].split(";")) {
    const field = /^\s*([A-Za-z_][A-Za-z0-9_]*\??)\s*:\s*([\s\S]+?)\s*$/.exec(def);
    if (field) shape[field[1]] = field[2].replace(/\s+/g, " ");
  }
  return shape;
}

const TYPES = [
  "AssistantRefView",
  "AssistantWakeView",
  "AssistantOutputView",
  "AssistantPageView",
  "AssistantSkillView",
  "AssistantControlView",
  "AssistantSkillOverviewView",
];

describe("org-assistant schema sync", () => {
  // @covers FR-01.71
  it.each(TYPES)("%s: server canonical and client mirror declare the same fields with the same types", (name) => {
    const server = interfaceShape(SERVER_PATH, name);
    expect(Object.keys(server).length).toBeGreaterThan(0);
    expect(interfaceShape(CLIENT_PATH, name)).toEqual(server);
  });
});
