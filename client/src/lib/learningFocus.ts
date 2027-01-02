export interface LearningFocus {
  objective: string;
  include: string;
  exclude: string;
  generalization: string;
}

export const focusFields = ["objective", "include", "exclude", "generalization"] as const;
export const emptyLearningFocus: LearningFocus = {objective:"",include:"",exclude:"",generalization:""};
export function focusDraft(value: unknown): LearningFocus | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return;
  const raw = value as Record<string, unknown>;
  if (Object.keys(raw).length !== focusFields.length || !focusFields.every(key=>typeof raw[key]==="string" && (raw[key] as string).length<=1500)) return;
  return {objective:raw.objective as string,include:raw.include as string,exclude:raw.exclude as string,generalization:raw.generalization as string};
}
export function validLearningFocus(focus: LearningFocus): boolean {
  return !!focus.objective.trim() && focusFields.every(key=>focus[key].trim().length<=1500 &&
    !/[\p{Cf}\p{Zl}\p{Zp}\x00-\x08\x0B\x0C\x0E-\x1F\x7F-\x9F]/u.test(focus[key]));
}
export function focusAsText(focus: LearningFocus): string {
  return focusFields.map(key=>`${key[0].toUpperCase()+key.slice(1)}: ${focus[key]}`).join("\n");
}
