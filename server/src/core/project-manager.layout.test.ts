import { describe, expect, it, vi } from "vitest";

import { ProjectManager, type ProjectManagerDeps } from "./project-manager.js";

const NEW_RUN = "/tmp/proj/.shipwright/config/shipwright_run_config.json";
const OLD_RUN = "/tmp/proj/shipwright_run_config.json";
const STUB = "SHIPWRIGHT-POINTER/1\nmoved_to: .shipwright/config/\n";

function depsOver(store: Record<string, string>): ProjectManagerDeps {
  return {
    readFile: vi.fn(async (path: string) => store[path] ?? ""),
    writeFile: vi.fn(async (path: string, data: string) => { store[path] = data; }),
    existsSync: vi.fn((path: string) => path in store || path === "/tmp/proj" || path === "/projects"),
    mkdirSync: vi.fn(),
    readdirSync: vi.fn(() => []),
  };
}

describe("ProjectManager - config layout (release 0.38.0)", () => {
  // @covers FR-01.03
  it("isAdopted sees a run config at the new place and at the root", () => {
    const moved = new ProjectManager("/tmp/projects.json", depsOver({ [NEW_RUN]: "{}" }));
    const legacy = new ProjectManager("/tmp/projects.json", depsOver({ [OLD_RUN]: "{}" }));
    const none = new ProjectManager("/tmp/projects.json", depsOver({}));
    expect(moved.isAdopted("/tmp/proj")).toBe(true);
    expect(legacy.isAdopted("/tmp/proj")).toBe(true);
    expect(none.isAdopted("/tmp/proj")).toBe(false);
  });

  // @covers FR-01.03
  it("a project with only the root signpost (half-finished migration) still counts as adopted: it did adopt Shipwright", () => {
    const pm = new ProjectManager("/tmp/projects.json", depsOver({ [OLD_RUN]: STUB }));
    expect(pm.isAdopted("/tmp/proj")).toBe(true);
  });

  // @covers FR-01.03
  it("discover finds a project that keeps its configs at the new place", () => {
    const deps = depsOver({ "/projects/moved/.shipwright/config/shipwright_project_config.json": "{}" });
    (deps.readdirSync as ReturnType<typeof vi.fn>).mockReturnValue([
      { name: "moved", isDirectory: () => true },
    ]);
    const found = new ProjectManager("/tmp/projects.json", deps).discover("/projects");
    expect(found.map((p) => p.name)).toEqual(["moved"]);
  });

  // @covers FR-01.03
  it("updateAutonomy writes into the NEW place and leaves the root stub alone", async () => {
    const store: Record<string, string> = {
      "/tmp/projects.json": "[]",
      [NEW_RUN]: JSON.stringify({ status: "complete", other: "kept" }),
      [OLD_RUN]: STUB,
    };
    const pm = new ProjectManager("/tmp/projects.json", depsOver(store));
    const p = pm.create({ name: "T", path: "/tmp/proj", profile: "default", status: "active" });

    await pm.updateAutonomy(p.id, "autonomous");

    expect(JSON.parse(store[NEW_RUN])).toMatchObject({ autonomy: "autonomous", other: "kept" });
    expect(store[OLD_RUN]).toBe(STUB);
  });

  // @covers FR-01.03
  it("updateAutonomy never overwrites a pointer stub when the new place is missing", async () => {
    const store: Record<string, string> = { "/tmp/projects.json": "[]", [OLD_RUN]: STUB };
    const pm = new ProjectManager("/tmp/projects.json", depsOver(store));
    const p = pm.create({ name: "T", path: "/tmp/proj", profile: "default", status: "active" });

    await pm.updateAutonomy(p.id, "autonomous");

    expect(store[OLD_RUN]).toBe(STUB);
  });
});
