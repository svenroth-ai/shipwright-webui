/*
 * sw-capabilities.ts — what the Shipwright 2.0 core of a project can do, by the identifiers of `capabilities` in its
 * project status (`sw status --json`, core/sw-status-reader.ts). An identifier, never a sentence. A status kept from
 * before the server start or older than a failed read confirms nothing: the project's core may have changed since.
 */
import { getSharedSwStatusReader, type SwStatusFreshness, type SwStatusPeek, type SwStatusReader, type SwStatusRefresher } from "./sw-status-reader.js";

export type SwCapability = "start-fix" | "runner-outcome-models";

export type SwCapabilitySource = SwStatusReader & SwStatusPeek & SwStatusFreshness & SwStatusRefresher;

/** Whether the status the reader holds now lists it; starts no read. */
function confirmed(reader: SwCapabilitySource, projectPath: string, capability: SwCapability): boolean {
  const { status } = reader.known(projectPath);
  const listed: unknown = status?.capabilities;
  return !reader.kept(projectPath) && Array.isArray(listed) && listed.includes(capability);
}

/**
 * For a write that must not happen without it: no `sw` call where the held status confirms it, else the project is
 * read once and asked again. `error` is why that read failed.
 */
export async function swRequireCapability(
  projectPath: string,
  capability: SwCapability,
  reader: SwCapabilitySource = getSharedSwStatusReader(),
): Promise<{ listed: boolean; error: string | null }> {
  if (confirmed(reader, projectPath, capability)) return { listed: true, error: null };
  await reader.refresh(projectPath);
  return { listed: confirmed(reader, projectPath, capability), error: reader.known(projectPath).error };
}

/**
 * For a step that runs while the project is read: the question is asked when it matters, and once answered yes it
 * stays yes. Reads the project the ordinary way (the reader's cache and pause), and never waits.
 */
export function swCapabilityProbe(
  projectPath: string | undefined,
  capability: SwCapability,
  reader: SwCapabilitySource = getSharedSwStatusReader(),
): () => boolean {
  if (!projectPath) return () => false;
  reader.read(projectPath);
  let listed = false;
  return () => (listed ||= confirmed(reader, projectPath, capability));
}
