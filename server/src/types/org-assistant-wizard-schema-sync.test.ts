/*
 * org-assistant-wizard-schema-sync.test.ts — drift guard between the
 * new-assistant wizard's server-canonical types (`org-assistant-wizard.ts`)
 * and their verbatim client mirror (`client/src/lib/assistantWizardApi.ts`),
 * CLAUDE.md DO-NOT #7 (assistant-sessions WU 9A). Same field-by-field
 * comparison as `org-assistant-schema-sync.test.ts`.
 */

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const SERVER_PATH = resolve(__dirname, "org-assistant-wizard.ts");
const CLIENT_PATH = resolve(__dirname, "..", "..", "..", "client", "src", "lib", "assistantWizardApi.ts");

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
  "CreateAvailabilityView",
  "WakeOptionView",
  "WakeOptionsView",
  "AssistantModelCatalogue",
  "EffectiveAssistantModels",
  "IntentItemView",
  "IntentView",
  "SkillCheckView",
  "CheckTaskCreatedView",
  "CheckTaskResultView",
  "AssistantCreatedView",
];

describe("org-assistant-wizard schema sync", () => {
  // @covers FR-01.73
  it.each(TYPES)("%s: server canonical and client mirror declare the same fields with the same types", (name) => {
    const server = interfaceShape(SERVER_PATH, name);
    expect(Object.keys(server).length).toBeGreaterThan(0);
    expect(interfaceShape(CLIENT_PATH, name)).toEqual(server);
  });
});
