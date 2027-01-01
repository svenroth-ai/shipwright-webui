/*
 * core/settings-reader.ts — read-only GlobalSettings access for server-side
 * consumers outside `/api/settings`, matching its
 * default-merge behavior so both paths agree on what "no settings.json yet"
 * means; kept as a small, dependency-injected sibling rather than importing
 * the route module itself (which owns PUT's lock/write concerns this reader
 * has no business touching).
 */
import { CODEX_MODEL_SLUG_PATTERN } from "../external/launch/parse-body.js";
import type { GlobalSettings } from "../types/settings.js";

export const DEFAULT_GLOBAL_SETTINGS: GlobalSettings = {
  port: 3847,
  maxConcurrent: 3,
  heartbeatIntervalMs: 30000,
  runtimeDefault: "claude",
};

export interface SettingsReaderDeps {
  readFile: (path: string, encoding: string) => Promise<string>;
  existsSync: (path: string) => boolean;
}

/**
 * Back-compat for the `codexRuntimeDefault` -> `runtimeDefault` rename
 * (Codextender integration, Part B.1). A settings.json written before the
 * rename has `codexRuntimeDefault` but no `runtimeDefault`; without this,
 * the parsed value is silently dropped on read and an operator's configured
 * default reverts to "claude". Read-side only — a PUT always writes
 * whatever field name the caller sends, so a re-save completes the
 * migration on disk.
 */
export function migrateLegacyRuntimeDefault(
  parsed: Record<string, unknown>,
): Record<string, unknown> {
  if (parsed.runtimeDefault !== undefined) return parsed;
  const legacy = parsed.codexRuntimeDefault;
  if (legacy !== "claude" && legacy !== "codex") return parsed;
  return { ...parsed, runtimeDefault: legacy };
}

// Ignore the retired timeout on read and on the next normal write.
export function withoutRetiredSettings(settings: Record<string, unknown>): Record<string, unknown> {
  const copy = { ...settings };
  delete copy.codexStallTimeoutMinutes;
  return copy;
}

/** The stored Codex default model as a value fit for a command line, or undefined (a hand-edited file included). */
export function usableCodexModel(value: unknown): string | undefined {
  return typeof value === "string" && CODEX_MODEL_SLUG_PATTERN.test(value) ? value : undefined;
}

export async function readGlobalSettings(
  settingsPath: string,
  deps: SettingsReaderDeps,
): Promise<GlobalSettings> {
  if (!deps.existsSync(settingsPath)) return { ...DEFAULT_GLOBAL_SETTINGS };
  try {
    const content = await deps.readFile(settingsPath, "utf-8");
    if (!content.trim()) return { ...DEFAULT_GLOBAL_SETTINGS };
    return {
      ...DEFAULT_GLOBAL_SETTINGS,
      ...withoutRetiredSettings(migrateLegacyRuntimeDefault(JSON.parse(content))),
    };
  } catch {
    return { ...DEFAULT_GLOBAL_SETTINGS };
  }
}
