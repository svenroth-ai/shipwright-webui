/*
 * sw-reopen.ts — re-opening a delivered Shipwright 2.0 change: a NEW change that refers to the earlier one
 * (`sw start --reopens <id>`); the earlier change is never altered. Whether a core knows this is read from the
 * structure of its status: its change entries carry the key `reopens` (the earlier change's id, or null).
 */
import {
  getSharedSwStatusReader, type SwStatusFreshness, type SwStatusPeek, type SwStatusRefresher,
} from "./sw-status-reader.js";

/** A change id, as the routes of `external/sw-start` accept it. */
export const isSwChangeId = (value: unknown): value is string =>
  typeof value === "string" && value.length <= 200 && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value);

const knowsReopens = (change: object): boolean => Object.hasOwn(change, "reopens");

export interface SwReopenFields {
  /** The card or page offers "Re-open". */
  swReopen?: true;
  /** The earlier change this one re-opens, and its name where the status lists it. */
  swReopens?: string;
  swReopensTitle?: string;
}

/** What a change's card says about re-opening; `all` are the changes of the same status, `nameOf` names one. */
export function swReopenFields<C extends { id: string }>(
  change: { delivery?: { status?: string } | null; reopens?: unknown },
  all: readonly C[],
  nameOf: (change: C) => string,
): SwReopenFields {
  if (!knowsReopens(change)) return {};
  const earlier = isSwChangeId(change.reopens) ? change.reopens : undefined;
  const named = earlier ? all.find((c) => c.id === earlier) : undefined;
  const title = named && nameOf(named);
  return {
    ...(change.delivery?.status === "delivered" ? { swReopen: true as const } : {}),
    ...(earlier ? { swReopens: earlier } : {}),
    ...(title ? { swReopensTitle: title } : {}),
  };
}

/*
 * An older core does not refuse `sw start --reopens`: it would start a change with the option in its intent. So the
 * start goes ahead only where a status read now shows the key; a kept or failed read confirms nothing.
 */
export async function swRequireReopens(
  projectPath: string,
  reader: SwStatusPeek & SwStatusFreshness & SwStatusRefresher = getSharedSwStatusReader(),
): Promise<void> {
  const known = (): boolean => !reader.kept(projectPath) && (reader.known(projectPath).status?.changes ?? []).some(knowsReopens);
  if (known()) return;
  await reader.refresh(projectPath);
  if (known()) return;
  const { error } = reader.known(projectPath);
  if (error) throw new Error(`Nothing was started: the status of Shipwright 2.0 of this project could not be read, so re-opening is not confirmed. ${error}`);
  throw new Error("Nothing was started: Shipwright 2.0 of this project does not support re-opening a change.");
}
