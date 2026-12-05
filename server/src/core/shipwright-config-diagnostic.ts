/*
 * Says why a migrated project reads as "not configured".
 *
 * A project that moved its `shipwright_*` files (Shipwright 0.38.0) keeps a pointer stub at the
 * root. When the stub is there but `.shipwright/config/shipwright_run_config.json` is not, the
 * move was interrupted or the copy never reached this checkout (for example an ignore rule that
 * hid it). Every reader then finds only the stub, parses nothing and quietly shows the project
 * as having no preview; this names the cause once per project instead.
 *
 * Mirror of the framework's `incomplete_migration` error (`shipwright_layout.py`) for the webui
 * side; ADR-080 forbids importing it.
 */

import { isPointerStub, SHIPWRIGHT_CONFIG_DIR } from "./shipwright-config-path.js";

const reported = new Set<string>();

/**
 * Warns once per project (and per server process) when `configFile` (the file a reader resolved) is the
 * pointer stub.
 * Always returns `false`, so a reader can `return` it from its "cannot read the config" path.
 */
export function noteIncompleteMigration(
  projectPath: string,
  configFile: string,
  readFileSync: (path: string, encoding: "utf-8") => string,
): false {
  if (reported.has(projectPath)) return false;
  let text: string;
  try {
    text = readFileSync(configFile, "utf-8");
  } catch {
    return false;
  }
  if (!isPointerStub(text)) return false;
  reported.add(projectPath);
  console.warn(
    `[project-manager] ${projectPath}: incomplete Shipwright migration - the root ` +
      `shipwright_run_config.json is a pointer stub but ${SHIPWRIGHT_CONFIG_DIR}/shipwright_run_config.json ` +
      `is missing. Restore it from git history (or a backup), then run migrate_root_files.py again.`,
  );
  return false;
}
