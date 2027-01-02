export interface LearningFocus {
  objective: string;
  include: string;
  exclude: string;
  generalization: string;
}

/** The same four plain-text fields as the Leadwright structured focus contract. */
export function learningFocus(value: unknown): LearningFocus | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return;
  const raw = value as Record<string, unknown>;
  const fields = ["objective", "include", "exclude", "generalization"] as const;
  if (Object.keys(raw).length !== fields.length) return;
  const valid = (text: unknown): text is string => typeof text === "string" && text.trim().length <= 1500 &&
    !/[\p{Cf}\p{Zl}\p{Zp}\x00-\x08\x0B\x0C\x0E-\x1F\x7F-\x9F]/u.test(text);
  const {objective, include, exclude, generalization} = raw;
  if (!valid(objective) || !objective.trim() || !valid(include) || !valid(exclude) || !valid(generalization)) return;
  return {objective:objective.trim(),include:include.trim(),exclude:exclude.trim(),generalization:generalization.trim()};
}
