/*
 * Which Shipwright a project uses: 1.0 (the plugin set) or 2.0 (the `sw` command
 * line, `sw.py` in the project root). A project without the setting is 1.0, so
 * an existing registry entry keeps its behaviour without being rewritten.
 */
import { statSync } from "node:fs";
import path from "node:path";
import type { ProjectSettings, ShipwrightVersion } from "../types/project.js";

export function shipwrightVersionOf(settings: ProjectSettings | undefined): ShipwrightVersion {
  return settings?.shipwrightVersion === "2.0" ? "2.0" : "1.0";
}

/** False only when a request carries a version that is neither "1.0" nor "2.0". */
export function hasValidVersionSetting(settings: unknown): boolean {
  if (typeof settings !== "object" || settings === null || !("shipwrightVersion" in settings)) return true;
  const value = (settings as { shipwrightVersion?: unknown }).shipwrightVersion;
  return value === "1.0" || value === "2.0";
}

/** True when the project folder holds a regular file `sw.py`. */
export function hasSwEntry(projectPath: string): boolean {
  if (!projectPath) return false;
  try {
    return statSync(path.join(projectPath, "sw.py")).isFile();
  } catch {
    return false;
  }
}
