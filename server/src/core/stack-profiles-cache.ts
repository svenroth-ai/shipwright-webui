/*
 * stack-profiles-cache.ts — the profile list runs a Python program. Its answer is
 * kept until something it is made of changes: the resolver itself, or a file of a
 * folder it looks in (the project's, the user's and the bundled profiles).
 */
import { readdirSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { listStackProfiles, resolveProfileScript, type StackProfileDeps } from "./stack-profiles.js";

const stamp = (file: string): string => {
  const { mtimeMs, size } = statSync(file);
  return `${file}:${mtimeMs}:${size}`;
};
/** Every entry of a folder. An absent one is said; one that cannot be read throws, so nothing is kept. */
const folder = (dir: string): string => {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return "absent";
    throw err;
  }
  return `there:${names.filter((name) => name !== "__pycache__").sort().map((name) => stamp(path.join(dir, name))).join("|")}`;
};

/** Null where the resolver cannot be looked at: then nothing is kept. */
export function profilesFingerprint(projectRoot: string | undefined, deps: StackProfileDeps = {}): string | null {
  try {
    const script = resolveProfileScript(deps);
    if (!script) return null;
    const user = process.env.SHIPWRIGHT_USER_PROFILES_DIR || path.join(deps.homeDir ?? os.homedir(), ".shipwright", "profiles");
    return [
      // The resolver and what it imports lie in its folder and the one above.
      folder(path.dirname(script)),
      folder(path.resolve(script, "..", "..")),
      folder(path.resolve(script, "..", "..", "..", "profiles")),
      folder(user),
      projectRoot ? folder(path.join(projectRoot, ".shipwright", "profiles")) : "",
    ].join("\n");
  } catch {
    return null;
  }
}

/** `listStackProfiles`, answered from the last result while its sources are unchanged. */
export function createStackProfileList(deps: StackProfileDeps = {}, list = listStackProfiles) {
  const kept = new Map<string, { from: string; outcome: ReturnType<typeof listStackProfiles> }>();
  return (projectRoot: string | undefined): ReturnType<typeof listStackProfiles> => {
    const from = profilesFingerprint(projectRoot, deps);
    if (from === null) return list({ projectRoot }, deps);
    const hit = kept.get(projectRoot ?? "");
    if (hit?.from === from) return hit.outcome;
    const outcome = list({ projectRoot }, deps);
    kept.set(projectRoot ?? "", { from, outcome });
    // Only a good answer stays: an outage is asked again.
    const drop = () => void (kept.get(projectRoot ?? "")?.outcome === outcome && kept.delete(projectRoot ?? ""));
    outcome.then((result) => result.status !== "ok" && drop(), drop);
    return outcome;
  };
}
