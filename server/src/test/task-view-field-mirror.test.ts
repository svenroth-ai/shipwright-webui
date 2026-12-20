/*
 * Drift guard (FR-01.86 unit 4, R-9): the per-task `view` field of the server's task type and the client's mirror
 * declare the same literal, and the client's refusal texts cover every code the route can answer.
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const read = (rel: string) => readFileSync(resolve(ROOT, rel), "utf-8");
const FIELD = /^\s*view\?: ("[a-z]+"(?: \| "[a-z]+")*);/m;

describe("task view field mirror", () => {
  // @covers FR-01.86
  it("server and client declare the same optional literal", () => {
    const server = FIELD.exec(read("server/src/core/sdk-sessions-store.ts"))?.[1];
    const client = FIELD.exec(read("client/src/lib/externalApi.ts"))?.[1];
    expect(server).toBe('"terminal"');
    expect(client).toBe(server);
  });

  // @covers FR-01.86
  it("the server loader reads the same literal", () => {
    expect(read("server/src/core/task-view-field.ts")).toContain('src.view === "terminal"');
  });

  // @covers FR-01.86
  it("every code the view route answers has a client text", async () => {
    const handover = read("server/src/external/task-view/handover.ts") + read("server/src/external/task-view/routes.ts");
    const codes = [...handover.matchAll(/(?:refuse|error: )\(?"([a-z_]+)"/g)].map((m) => m[1]!);
    const client = read("client/src/lib/chatRefusalText.ts");
    for (const code of new Set(codes)) {
      if (["task_not_found", "invalid_view"].includes(code)) continue; // task_not_found is in the table, invalid_view is client-impossible
      expect(client, code).toContain(`${code}:`);
    }
    expect(codes.length).toBeGreaterThan(5);
  });
});
