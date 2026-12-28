import type {
  ProcessCapability,
  ProcessRun,
  ProcessStep,
  ReviewRule,
  WorkAssignment,
  WorkIntegrity,
  WorkOutput,
  WorkReview,
  WorkSnapshot,
} from "../types/org-work.js";

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const key = (value: unknown): value is string =>
  typeof value === "string" && /^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/.test(value);
const text = (value: unknown, max = 4000): value is string =>
  typeof value === "string" && value.trim().length > 0 && value.length <= max && !value.includes("\0");
const natural = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const timestamp = (value: unknown): value is string => text(value, 64) && Number.isFinite(Date.parse(value));
const optional = <T>(value: unknown, test: (input: unknown) => input is T): value is T | undefined =>
  value === undefined || test(value);
const oneOf = <T extends string>(value: unknown, choices: readonly T[]): value is T =>
  typeof value === "string" && choices.includes(value as T);
const list = <T>(value: unknown, parse: (row: unknown) => T | null, max: number): T[] | null => {
  if (!Array.isArray(value) || value.length > max) return null;
  const rows = value.map(parse);
  return rows.every((row): row is T => row !== null) ? rows : null;
};

export function reviewRulesView(value: unknown): ReviewRule[] | null {
  const rows = list(
    value,
    (row): ReviewRule | null => {
      if (
        !record(row) ||
        !key(row.reviewer) ||
        !oneOf(row.scope, ["all", "extensions", "types"]) ||
        !text(row.brief, 500) ||
        !Array.isArray(row.values) ||
        row.values.length > 32 ||
        !row.values.every((v) => typeof v === "string" && /^[a-z0-9][a-z0-9_-]{0,39}$/.test(v)) ||
        new Set(row.values).size !== row.values.length ||
        (row.scope === "all" ? row.values.length !== 0 : row.values.length === 0)
      )
        return null;
      return {
        reviewer: row.reviewer,
        scope: row.scope,
        values: row.values,
        brief: row.brief.trim(),
      };
    },
    12,
  );
  return rows && new Set(rows.map((row) => row.reviewer)).size === rows.length ? rows : null;
}

function reviewView(row: unknown): WorkReview | null {
  if (
    !record(row) ||
    !key(row.id) ||
    !key(row.reviewer) ||
    typeof row.required !== "boolean" ||
    !text(row.brief) ||
    !oneOf(row.status, ["pending", "passed", "changes", "stale"]) ||
    !optional(row.feedback, text) ||
    !timestamp(row.at) ||
    !optional(row.requestedAt, timestamp)
  )
    return null;
  return {
    id: row.id,
    reviewer: row.reviewer,
    required: row.required,
    brief: row.brief,
    status: row.status,
    at: row.at,
    ...(row.feedback !== undefined ? { feedback: row.feedback } : {}),
    ...(row.requestedAt !== undefined ? { requestedAt: row.requestedAt } : {}),
  };
}
function assignmentView(row: unknown): WorkAssignment | null {
  if (
    !record(row) ||
    !key(row.id) ||
    !key(row.owner) ||
    !key(row.assignee) ||
    !text(row.brief) ||
    !oneOf(row.status, ["open", "working", "returned", "blocked", "closed"]) ||
    !timestamp(row.at) ||
    !natural(row.messages) ||
    !natural(row.corrections) ||
    !natural(row.attempts) ||
    !optional(row.parent, key) ||
    !optional(row.progress, text) ||
    !optional(row.outputId, key) ||
    !optional(row.taskId, key) ||
    !optional(row.itemId, key) ||
    !optional(row.next, key)
  )
    return null;
  return {
    id: row.id,
    owner: row.owner,
    assignee: row.assignee,
    brief: row.brief,
    status: row.status,
    at: row.at,
    messages: row.messages,
    corrections: row.corrections,
    attempts: row.attempts,
    ...(row.parent !== undefined ? { parent: row.parent } : {}),
    ...(row.progress !== undefined ? { progress: row.progress } : {}),
    ...(row.outputId !== undefined ? { outputId: row.outputId } : {}),
    ...(row.taskId !== undefined ? { taskId: row.taskId } : {}),
    ...(row.itemId !== undefined ? { itemId: row.itemId } : {}),
    ...(row.next !== undefined ? { next: row.next } : {}),
  };
}
export const OUTPUT_INTEGRITIES = [
  "current",
  "changed",
  "unavailable",
  "reference",
  "legacy",
  "unchecked",
] as const;
export function outputIntegrity(value: unknown): WorkIntegrity | null {
  return oneOf(value, OUTPUT_INTEGRITIES) ? value : null;
}
function versionView(value: unknown): NonNullable<WorkOutput["output"]["version"]> | null {
  if (
    !record(value) ||
    !oneOf(value.kind, ["file", "reference"]) ||
    typeof value.sha256 !== "string" ||
    !/^[0-9a-f]{64}$/.test(value.sha256) ||
    !natural(value.bytes)
  )
    return null;
  return { kind: value.kind, sha256: value.sha256, bytes: value.bytes };
}
function outputView(row: unknown): WorkOutput | null {
  if (
    !record(row) ||
    !key(row.id) ||
    !key(row.groupId) ||
    !natural(row.versionNumber) ||
    row.versionNumber < 1 ||
    !record(row.output) ||
    !optional(row.supersedes, key) ||
    !optional(row.itemId, key) ||
    !optional(row.next, key) ||
    !optional(row.decidedAt, timestamp) ||
    !optional(row.decidedBy, key) ||
    !Array.isArray(row.blocked) ||
    row.blocked.length > 32 ||
    !row.blocked.every(key)
  )
    return null;
  const output = row.output,
    integrity = outputIntegrity(row.integrity),
    reviews = list(row.reviews, reviewView, 128);
  if (
    integrity === null ||
    reviews === null ||
    !key(output.assistant) ||
    !text(output.name, 1000) ||
    !timestamp(output.at) ||
    !oneOf(output.status, ["draft", "proposed", "approved", "rejected"]) ||
    !optional(output.reason, text) ||
    !optional(output.approvedBy, key) ||
    !optional(output.resultType, key)
  )
    return null;
  const version = output.version === undefined ? undefined : versionView(output.version);
  if (version === null) return null;
  return {
    id: row.id,
    groupId: row.groupId,
    versionNumber: row.versionNumber,
    integrity,
    reviews,
    blocked: row.blocked,
    output: {
      assistant: output.assistant,
      name: output.name,
      status: output.status,
      at: output.at,
      ...(output.approvedBy !== undefined ? { approvedBy: output.approvedBy } : {}),
      ...(output.reason !== undefined ? { reason: output.reason } : {}),
      ...(output.resultType !== undefined ? { resultType: output.resultType } : {}),
      ...(version ? { version } : {}),
    },
    ...(row.supersedes !== undefined ? { supersedes: row.supersedes } : {}),
    ...(row.itemId !== undefined ? { itemId: row.itemId } : {}),
    ...(row.next !== undefined ? { next: row.next } : {}),
    ...(row.decidedAt !== undefined ? { decidedAt: row.decidedAt } : {}),
    ...(row.decidedBy !== undefined ? { decidedBy: row.decidedBy } : {}),
  };
}
function processStep(value: unknown): ProcessStep | null {
  if (
    !record(value) ||
    !key(value.assistant) ||
    !key(value.capability) ||
    !oneOf(value.role, ["create", "check", "advice", "final"]) ||
    !oneOf(value.scope, ["all", "extensions", "types"]) ||
    !Array.isArray(value.values) ||
    value.values.length > 32 ||
    !value.values.every((v) => typeof v === "string" && /^[a-z0-9][a-z0-9_-]{0,39}$/.test(v)) ||
    new Set(value.values).size !== value.values.length ||
    (value.scope === "all" ? value.values.length !== 0 : value.values.length === 0)
  )
    return null;
  return {
    assistant: value.assistant,
    capability: value.capability,
    role: value.role,
    scope: value.scope,
    values: value.values,
  };
}
export function processPlanView(value: unknown): ProcessStep[] | null {
  const rows = list(value, processStep, 12);
  if (!rows) return null;
  if (rows.length === 0) return rows;
  const first = rows[0],
    last = rows.at(-1)!;
  return rows.length >= 2 &&
    first.role === "create" &&
    last.role === "final" &&
    first.scope === "all" &&
    last.scope === "all" &&
    rows.filter((row) => row.role === "final").length === 1
    ? rows
    : null;
}
function capabilityView(value: unknown): ProcessCapability | null {
  if (!record(value) || !key(value.assistant) || !text(value.skill, 256)) return null;
  const capabilities = list(
    value.capabilities,
    (row) => (record(row) && key(row.id) && text(row.name, 500) ? { id: row.id, name: row.name } : null),
    128,
  );
  return capabilities ? { assistant: value.assistant, skill: value.skill, capabilities } : null;
}
function processRun(value: unknown): ProcessRun | null {
  if (
    !record(value) ||
    !key(value.id) ||
    !key(value.owner) ||
    !timestamp(value.at) ||
    !text(value.brief) ||
    !oneOf(value.status, ["open", "blocked", "returned", "closed"]) ||
    !optional(value.outputId, key) ||
    !optional(value.next, key)
  )
    return null;
  const steps = list(
    value.steps,
    (row) => {
      const step = processStep(row);
      if (
        !step ||
        !record(row) ||
        !oneOf(row.status, ["pending", "waiting", "done", "skipped", "blocked", "stale"]) ||
        !optional(row.at, timestamp) ||
        !optional(row.assignmentId, key) ||
        !optional(row.outputId, key) ||
        !optional(row.reviewId, key) ||
        !optional(row.itemId, key)
      )
        return null;
      return {
        ...step,
        status: row.status,
        ...(row.at ? { at: row.at } : {}),
        ...(row.assignmentId ? { assignmentId: row.assignmentId } : {}),
        ...(row.outputId ? { outputId: row.outputId } : {}),
        ...(row.reviewId ? { reviewId: row.reviewId } : {}),
        ...(row.itemId ? { itemId: row.itemId } : {}),
      };
    },
    12,
  );
  if (!steps) return null;
  return {
    id: value.id,
    owner: value.owner,
    at: value.at,
    brief: value.brief,
    status: value.status,
    steps,
    ...(value.outputId ? { outputId: value.outputId } : {}),
    ...(value.next ? { next: value.next } : {}),
  };
}
export function workView(value: unknown): Omit<WorkSnapshot, "reviewRules" | "rev" | "workPlan"> | null {
  if (
    !record(value) ||
    typeof value.truncated !== "boolean" ||
    !optional(value.planCurrent, (v) => typeof v === "boolean")
  )
    return null;
  const assignments = list(value.assignments, assignmentView, 512),
    outputs = list(value.outputs, outputView, 512);
  if (
    !assignments ||
    !outputs ||
    new Set(assignments.map((row) => row.id)).size !== assignments.length ||
    new Set(outputs.map((row) => row.id)).size !== outputs.length
  )
    return null;
  // A partial bounded projection may omit parents, but a cycle would hide all its members in the browser tree.
  const byId = new Map(assignments.map((row) => [row.id, row]));
  for (const assignment of assignments) {
    const seen = new Set<string>();
    let current: WorkAssignment | undefined = assignment;
    while (current) {
      if (seen.has(current.id)) return null;
      seen.add(current.id);
      current = current.parent ? byId.get(current.parent) : undefined;
    }
  }
  const capabilities =
    value.capabilities === undefined ? undefined : list(value.capabilities, capabilityView, 512);
  const runs = value.runs === undefined ? undefined : list(value.runs, processRun, 512);
  if (capabilities === null || runs === null || (capabilities === undefined) !== (runs === undefined))
    return null;
  return {
    assignments,
    outputs,
    truncated: value.truncated,
    ...(typeof value.planCurrent === "boolean" ? { planCurrent: value.planCurrent } : {}),
    ...(capabilities ? { capabilities } : {}),
    ...(runs ? { runs } : {}),
  };
}
