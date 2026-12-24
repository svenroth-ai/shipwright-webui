const object = (raw: unknown): Record<string, unknown> | undefined =>
  raw !== null && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : undefined;
const token = (raw: unknown): raw is string => typeof raw === "string" && /^[a-f0-9]{64}$/.test(raw);
const id = (raw: unknown): raw is string => typeof raw === "string" && /^learning\.[a-z0-9-]{1,120}$/.test(raw);
const text = (raw: unknown, max: number): raw is string => typeof raw === "string" && raw.length <= max;
function lesson(raw: unknown) {
  const value = object(raw);
  if (!value || !id(value.decision) || typeof value.hash !== "string" || !/^[a-f0-9]{16}$/.test(value.hash)) return null;
  return { decision: value.decision, hash: value.hash };
}
export function consolidationRequest(raw: unknown) {
  const value = object(raw);
  if (!value) return null;
  const { action, scope } = value;
  if (scope !== "personal" && scope !== "shared") return null;
  const count = Object.keys(value).length;
  if (action === "consolidation-status" && (count === 2 || (count === 3 && id(value.after)))) {
    return { action, scope, ...(id(value.after) ? { after: value.after } : {}) };
  }
  if (action === "consolidation-prepare" && (count === 3 || (count === 4 && value.delivery === "version")) && Array.isArray(value.lessons) &&
      value.lessons.length > 0 && value.lessons.length <= 4096 && value.lessons.every((row) => Object.keys(object(row) ?? {}).length === 2)) {
    const lessons = value.lessons.map(lesson);
    if (lessons.every((row) => row !== null) && new Set(lessons.map((row) => row.decision)).size === lessons.length) return { action, scope, lessons, ...(value.delivery === "version" ? { delivery: value.delivery } : {}) };
  }
  if (action === "consolidation-activate" && count === 4 && token(value.token) && value.reviewed === true) return { action, scope, token: value.token, reviewed: true };
  if (action === "consolidation-retire" && count === 5 && token(value.token) && value.reviewed === true &&
      typeof value.rule === "number" && Number.isInteger(value.rule) && value.rule >= 0 && value.rule <= 4095) {
    return { action, scope, token: value.token, rule: value.rule, reviewed: true };
  }
  if (action === "consolidation-version-rollback" && count === 4 && token(value.token) && value.reviewed === true)
    return { action, scope, token: value.token, reviewed: true };
  if (action === "consolidation-rollback" && count === 3 && token(value.token)) return { action, scope, token: value.token };
  return null;
}
type Request = NonNullable<ReturnType<typeof consolidationRequest>>;

function rulesOf(raw: unknown) {
  if (!Array.isArray(raw) || raw.length > 4096) return null;
  const rules = [];
  for (const item of raw) {
    const rule = object(item);
    if (!rule || !text(rule.instruction, 1200) || !Array.isArray(rule.decisions) || rule.decisions.length > 4096 || !rule.decisions.every(id) ||
        !Array.isArray(rule.examples) || rule.examples.length > 4096) return null;
    const examples = [];
    for (const rawExample of rule.examples) {
      const example = object(rawExample);
      if (!example || !id(example.decision) || !text(example.situation, 360) || !text(example.expected, 360)) return null;
      examples.push({ decision: example.decision, situation: example.situation, expected: example.expected });
    }
    const step = object(rule.step);
    const transform = object(step?.transform);
    if (rule.step !== undefined && (!step || !text(step.name, 40) || !transform || !text(transform.code, 4096) ||
        !Array.isArray(transform.tests) || transform.tests.length < 2 || transform.tests.length > 6 ||
        !transform.tests.every((row) => text(object(row)?.input, 4096) && text(object(row)?.expected, 4096)))) return null;
    rules.push({ instruction: rule.instruction, decisions: rule.decisions, examples,
      ...(step && transform ? { step: { name: step.name, code: transform.code, tests: transform.tests } } : {}) });
  }
  return rules;
}
export function consolidationReply(raw: unknown, request: Request) {
  const value = object(raw);
  if (!value || value.scope !== request.scope || !Array.isArray(value.available) || value.available.length > 6 ||
      !Array.isArray(value.active) || value.active.length > 8 ||
      (value.next !== undefined && !id(value.next)) || (value.message !== undefined && !text(value.message, 1000))) return null;
  const available = [];
  for (const item of value.available) {
    const ref = lesson(item);
    const words = object(item)?.text;
    if (!ref || !text(words, 2000)) return null;
    available.push({ ...ref, text: words });
  }
  const active = [];
  for (const item of value.active) {
    const version = object(item);
    if (!version || !token(version.token) || typeof version.valid !== "boolean" || typeof version.rules !== "number" ||
        !Number.isInteger(version.rules) || version.rules < 0 || version.rules > 4096) return null;
    if (!Array.isArray(version.unavailable) || version.unavailable.length > 4096) return null;
    const unavailable = [];
    for (const rawRule of version.unavailable) {
      const rule = object(rawRule);
      if (!rule || typeof rule.index !== "number" || !Number.isInteger(rule.index) || rule.index < 0 || rule.index > 4095 ||
          !Array.isArray(rule.decisions) || rule.decisions.length < 1 || rule.decisions.length > 4096 || !rule.decisions.every(id)) return null;
      unavailable.push({ index: rule.index, decisions: rule.decisions });
    }
    active.push({ token: version.token, valid: version.valid, rules: version.rules, unavailable });
  }
  const rawVersion = object(value.version);
  const version = rawVersion && text(rawVersion.name, 36) && /^lw-version-[a-f0-9]{24}$/.test(rawVersion.name) &&
    text(rawVersion.previous, 128) && token(rawVersion.token) && typeof rawVersion.valid === "boolean"
    ? { name: rawVersion.name, previous: rawVersion.previous, token: rawVersion.token, valid: rawVersion.valid } : undefined;
  if (value.version !== undefined && !version) return null;
  const rawDraft = object(value.draft);
  let draft;
  if (value.draft !== undefined) {
    const answer = object(rawDraft?.answer);
    const rules = rulesOf(answer?.rules);
    if (!rawDraft || !token(rawDraft.token) || !rules || !Array.isArray(answer?.outstanding) || answer.outstanding.length > 4096 ||
        (rawDraft.audit !== undefined && !text(rawDraft.audit, 6000))) return null;
    const outstanding = [];
    for (const item of answer.outstanding) {
      const issue = object(item);
      if (!issue || !text(issue.reason, 360) || !["conflict", "output-check", "unsupported"].includes(String(issue.kind)) ||
          !Array.isArray(issue.decisions) || issue.decisions.length === 0 || issue.decisions.length > 4096 || !issue.decisions.every(id)) return null;
      outstanding.push({ reason: issue.reason, kind: issue.kind, decisions: issue.decisions });
    }
    const copied = object(rawDraft.version);
    const comparison = copied && text(copied.name, 36) && /^lw-version-[a-f0-9]{24}$/.test(copied.name) &&
      text(copied.before, 48000) && text(copied.after, 48000) ? { name: copied.name, before: copied.before, after: copied.after } : undefined;
    if (rawDraft.version !== undefined && !comparison) return null;
    if (request.action === "consolidation-prepare" && (!("delivery" in request) || request.delivery !== "version") && comparison) return null;
    draft = { token: rawDraft.token, rules, outstanding, ...(rawDraft.audit ? { audit: rawDraft.audit } : {}), ...(comparison ? { comparison } : {}) };
  }
  if (request.action === "consolidation-activate" && active.at(-1)?.token !== request.token && version?.token !== request.token) return null;
  if (request.action === "consolidation-retire" && !active.some((item) => item.token === request.token &&
      item.unavailable.every((rule) => rule.index !== request.rule))) return null;
  if (request.action === "consolidation-rollback" && active.some((item) => item.token === request.token)) return null;
  return { scope: value.scope, available, active, ...(draft ? { draft } : {}), next: value.next, message: value.message, ...(version ? { version } : {}) };
}
