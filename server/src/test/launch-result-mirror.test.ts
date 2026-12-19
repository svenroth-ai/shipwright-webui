/*
 * Drift guard: the launch answer type, server source of truth vs the client's verbatim mirror
 * (DO-NOT #7 / ADR-080, FR-01.86, unit 3, E-3). Comments are stripped before the comparison.
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const strip = (src: string): string =>
  src
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .map((line) => (line.trimStart().startsWith("//") ? "" : line.replace(/\s\/\/\s.*$/, "")))
    .join("\n")
    .replace(/\s+/g, " ")
    .trim();
const read = (rel: string): string => strip(readFileSync(resolve(ROOT, rel), "utf-8"));

// @covers FR-01.86
describe("launch answer type: server model vs client mirror", () => {
  it("the client mirror equals the server model, comments aside", () => {
    expect(read("client/src/types/launchResult.ts")).toBe(read("server/src/types/launch-result.ts"));
  });

  it("a discriminator removed from the client mirror is detected", () => {
    const broken = read("client/src/types/launchResult.ts").replace('target: "chat";', "");
    expect(broken).not.toBe(read("server/src/types/launch-result.ts"));
  });
});
