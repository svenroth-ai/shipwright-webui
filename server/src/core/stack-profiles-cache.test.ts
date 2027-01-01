/* The profile list is kept only while nothing it is made of has changed. */
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createStackProfileList, profilesFingerprint } from "./stack-profiles-cache.js";

const root = mkdtempSync(path.join(os.tmpdir(), "sw-profiles-"));
const shared = path.join(root, "shared");
const script = path.join(shared, "scripts", "tools", "resolve_profile.py");
mkdirSync(path.dirname(script), { recursive: true });
writeFileSync(script, "");
vi.stubEnv("SHIPWRIGHT_RESOLVE_PROFILE_SCRIPT", script);
vi.stubEnv("SHIPWRIGHT_USER_PROFILES_DIR", path.join(root, "user"));
afterEach(() => rmSync(path.join(root, "user"), { recursive: true, force: true }));

// @covers FR-01.01
describe("the key of the kept profile list", () => {
  it("changes with a module the resolver imports, and tells an absent folder from an empty one", async () => {
    const list = vi.fn(async () => ({ status: "ok" }) as never);
    const read = createStackProfileList({}, list);
    await read(undefined);
    await read(undefined);
    expect(list).toHaveBeenCalledTimes(1);
    writeFileSync(path.join(shared, "scripts", "profile_resolver.py"), "# changed");
    await read(undefined);
    expect(list).toHaveBeenCalledTimes(2);
    mkdirSync(path.join(root, "user"));
    await read(undefined);
    expect(list).toHaveBeenCalledTimes(3);
  });

  it("matches nothing while an entry cannot be read", () => {
    mkdirSync(path.join(root, "user"));
    // A junction to nothing: listed, and not to be looked at.
    symlinkSync(path.join(root, "gone"), path.join(root, "user", "broken"), "junction");
    expect(profilesFingerprint(undefined)).toBeNull();
  });
});
