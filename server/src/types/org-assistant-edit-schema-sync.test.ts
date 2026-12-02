/*
 * org-assistant-edit-schema-sync.test.ts — drift guard between the Edit
 * dialogs' server-canonical types (`org-assistant-edit.ts`) and their
 * verbatim client mirror (`client/src/lib/assistantEditApi.ts`), CLAUDE.md
 * DO-NOT #7 (assistant-sessions WU 9B). Same field-and-type comparison as
 * `org-assistant-schema-sync.test.ts`, plus the group union.
 */

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const SERVER_PATH = resolve(__dirname, "org-assistant-edit.ts");
const CLIENT_PATH = resolve(__dirname, "..", "..", "..", "client", "src", "lib", "assistantEditApi.ts");

function stripComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
}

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

function typeAlias(filePath: string, name: string): string {
  const m = new RegExp(`type ${name} =([^;]*);`).exec(stripComments(readFileSync(filePath, "utf-8")));
  if (!m) throw new Error(`type ${name} not found in ${filePath}`);
  return m[1].replace(/\s+/g, " ").trim();
}

describe("org-assistant-edit schema sync", () => {
  // @covers FR-01.71
  it.each(["AssistantSettingsSavedView", "AssistantSettingsSnapshot"])("%s: server canonical and client mirror declare the same fields with the same types", (name) => {
    const server = interfaceShape(SERVER_PATH, name);
    expect(Object.keys(server).length).toBeGreaterThan(0);
    expect(interfaceShape(CLIENT_PATH, name)).toEqual(server);
  });

  // @covers FR-01.71
  it("AssistantEditGroup: the same groups on both sides", () => {
    expect(typeAlias(CLIENT_PATH, "AssistantEditGroup")).toBe(typeAlias(SERVER_PATH, "AssistantEditGroup"));
  });
});
