import { describe, it, expect } from "vitest";
import { Hono } from "hono";
import { createSettingsRoutes } from "./settings.js";

const PATH = "/tmp/settings.json";

function setup(existing: string) {
  const storage: Record<string, string> = { [PATH]: existing };
  const app = new Hono();
  app.route("/", createSettingsRoutes(PATH, {
    readFile: async (p) => storage[p] ?? "",
    writeFile: async (p, d) => { storage[p] = d; },
    existsSync: (p) => p in storage,
    mkdirSync: () => {},
  }));
  const put = (body: object) => app.request("/api/settings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { put, stored: () => JSON.parse(storage[PATH]!) as Record<string, unknown> };
}

describe("PUT /api/settings codexDefaultModel", () => {
  // @covers FR-01.06
  it("stores a model beside Claude's and clears it with an empty value", async () => {
    const { put, stored } = setup(JSON.stringify({ defaultModel: "sonnet" }));
    expect((await put({ codexDefaultModel: "gpt-5.6-sol" })).status).toBe(200);
    expect(stored()).toMatchObject({ defaultModel: "sonnet", codexDefaultModel: "gpt-5.6-sol" });
    expect((await put({ codexDefaultModel: "" })).status).toBe(200);
    expect(stored().codexDefaultModel).toBe("");
  });

  // @covers FR-01.06
  it.each([[42], [null], ["two words"], ['a"; rm -rf /']])("refuses %j and writes nothing", async (value) => {
    const { put, stored } = setup("{}");
    const res = await put({ codexDefaultModel: value });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe("invalid_codex_default_model");
    expect(stored()).toEqual({});
  });
});
