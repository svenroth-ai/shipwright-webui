/*
 * The shared decision mechanism knows neither Leadwright nor Shipwright 2.0, and
 * neither side reaches into the other.
 */
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { describe, expect, it } from "vitest";

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const imports = (file: string): string[] =>
  [...readFileSync(path.join(SRC, file), "utf8").matchAll(/(?:from|import)\s*\(?\s*"([^"]+)"/g)].map((m) => m[1]);

// @covers FR-01.04
describe("decision mechanism imports", () => {
  it("the shared modules import from neither side", () => {
    for (const file of ["lib/heldDecision.ts", "components/common/DecisionNotes.tsx"]) {
      expect(imports(file).filter((i) => /assistant|item|org|lead|\bsw|inbox/i.test(i)), file).toEqual([]);
    }
  });

  it("the assistant items do not import from the 2.0 path", () => {
    const folder = "components/assistant-items";
    const files = [
      ...readdirSync(path.join(SRC, folder)).filter((f) => /\.tsx?$/.test(f) && !f.includes(".test.")).map((f) => `${folder}/${f}`),
      "pages/inbox/AssistantItems.tsx",
      "pages/inbox/WatcherInboxItem.tsx",
      "lib/itemsApi.ts",
    ];
    expect(files.length).toBeGreaterThan(3);
    for (const file of files) {
      expect(imports(file).filter((i) => /\/(Sw[A-Z]|useSw|sw[A-Z])/.test(i)), file).toEqual([]);
    }
  });

  it("the 2.0 path does not import from the assistant items", () => {
    const files = ["pages/inbox/useSwDecision.ts", "pages/inbox/SwInboxRow.tsx", "pages/inbox/SwActionPanel.tsx", "lib/swInboxApi.ts"];
    for (const file of files) {
      expect(imports(file).filter((i) => /assistant|itemsApi|lead/i.test(i)), file).toEqual([]);
    }
  });
});
