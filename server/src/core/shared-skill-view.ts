const SKILL_NAME_RE =
  /^[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9_-])?(\/[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9_-])?)*$/;
import type { SharedSkillRef, SharedSkillSnapshot } from "../types/org-shared-skills.js";

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const ref = (value: unknown): SharedSkillRef | null =>
  record(value) &&
  typeof value.name === "string" &&
  SKILL_NAME_RE.test(value.name) &&
  typeof value.sha256 === "string" &&
  /^[0-9a-f]{64}$/.test(value.sha256)
    ? { name: value.name, sha256: value.sha256 }
    : null;
export function sharedSkillRefs(value: unknown): SharedSkillRef[] | null {
  if (!Array.isArray(value) || value.length > 8) return null;
  const rows = value.map((row) =>
    record(row) && Object.keys(row).every((k) => k === "name" || k === "sha256") ? ref(row) : null,
  );
  if (
    !rows.every((row): row is SharedSkillRef => row !== null) ||
    new Set(rows.map((row) => row.name)).size !== rows.length
  )
    return null;
  return rows;
}
export function sharedSkillView(value: unknown): SharedSkillSnapshot | null {
  if (
    !record(value) ||
    !Array.isArray(value.available) ||
    value.available.length > 512 ||
    !Array.isArray(value.assigned) ||
    value.assigned.length > 8 ||
    typeof value.truncated !== "boolean" ||
    !Array.isArray(value.processOutline) ||
    value.processOutline.length > 12 ||
    !value.processOutline.every(
      (step) => typeof step === "string" && step.trim().length > 0 && step.length <= 160,
    )
  )
    return null;
  const available = value.available.map(ref);
  const assigned = value.assigned.map((row) => {
    const identity = ref(row);
    if (
      !identity ||
      !record(row) ||
      !(["current", "changed", "missing", "ambiguous", "unavailable"] as const).some(
        (status) => status === row.status,
      )
    )
      return null;
    return { ...identity, status: row.status as SharedSkillSnapshot["assigned"][number]["status"] };
  });
  if (
    !available.every((row): row is SharedSkillRef => row !== null) ||
    !assigned.every((row): row is SharedSkillSnapshot["assigned"][number] => row !== null) ||
    new Set(available.map((row) => row.name)).size !== available.length ||
    new Set(assigned.map((row) => row.name)).size !== assigned.length
  )
    return null;
  return { available, assigned, truncated: value.truncated, processOutline: value.processOutline };
}
