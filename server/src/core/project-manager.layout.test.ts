import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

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

// Real directories, not mocked paths: the tests above describe the layout through an in-memory store.
describe("hasPreviewCapability on real directories", () => {
  const REAL_STUB = "SHIPWRIGHT-POINTER/1\nmoved_to: .shipwright/config/\nmin_plugin_version: 0.38.0\n";
  const PROFILE = { name: "supabase-nextjs", dev_server: { command: "npm run dev", port: 3000 } };
  const dirs: string[] = [];
  afterEach(() => {
    vi.restoreAllMocks();
    for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
  });

  function project(layout: "root" | "migrated" | "stub-only" | "broken-root"): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pm-layout-"));
    dirs.push(dir);
    const config = JSON.stringify({ profile: "supabase-nextjs" });
    const root = path.join(dir, "shipwright_run_config.json");
    if (layout === "root") fs.writeFileSync(root, config);
    else if (layout === "broken-root") fs.writeFileSync(root, "{not json");
    else {
      fs.writeFileSync(root, REAL_STUB);
      if (layout === "migrated") {
        fs.mkdirSync(path.join(dir, ".shipwright", "config"), { recursive: true });
        fs.writeFileSync(path.join(dir, ".shipwright", "config", "shipwright_run_config.json"), config);
      }
    }
    return dir;
  }

  function manager(): ProjectManager {
    return new ProjectManager("/tmp/projects.json", {
      readFile: async () => "[]",
      writeFile: async () => {},
      existsSync: fs.existsSync,
      mkdirSync: () => {},
      readdirSync: () => [],
      loadProfile: () => PROFILE as never,
    });
  }

  // @covers FR-01.03
  it("reads the run config at the project root (not migrated yet)", () => {
    expect(manager().hasPreviewCapability(project("root"))).toBe(true);
  });

  // @covers FR-01.03
  it("reads the migrated copy and ignores the pointer stub at the root", () => {
    expect(manager().hasPreviewCapability(project("migrated"))).toBe(true);
  });

  // @covers FR-01.03
  it("says nothing for a clean layout or for a config that is simply broken", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    manager().hasPreviewCapability(project("root"));
    manager().hasPreviewCapability(project("migrated"));
    expect(manager().hasPreviewCapability(project("broken-root"))).toBe(false);
    expect(warn).not.toHaveBeenCalled();
  });

  // @covers FR-01.03
  it("incomplete migration: no preview, and one warning per project that names the missing file", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const first = project("stub-only");
    const second = project("stub-only");
    const pm = manager();
    expect(pm.hasPreviewCapability(first)).toBe(false);
    expect(pm.hasPreviewCapability(first)).toBe(false);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(pm.hasPreviewCapability(second)).toBe(false);
    expect(warn).toHaveBeenCalledTimes(2);
    const [a, b] = warn.mock.calls.map((c) => String(c[0]));
    expect(a).toContain("incomplete");
    expect(a).toContain(".shipwright/config/shipwright_run_config.json");
    expect(a).toContain(first);
    expect(b).toContain(second);
  });
});
