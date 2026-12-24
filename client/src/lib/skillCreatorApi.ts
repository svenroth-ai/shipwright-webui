import { decodeApiError } from "./externalApi";
import { ORG_API } from "./orgApi";

export type SkillPlan = {
  name: string; intent: string; capabilities: string[]; scenarios: string[]; boundaries: string[]; instructions: string;
  step?: { name: string; config: Record<string, unknown>; transform: { code: string; tests: { input: string; expected: string }[] } };
};
export type CreatorLearningRef = { line: number; hash: string };
export type CreatorLearningSource = { assistantId: string; learnings: CreatorLearningRef[] };
export type SkillDraft = {
  batches?: { themes: { capability: string; guidance: string; lines: number[] }[]; exceptions: string }[];
  revision: number; messages: { role: "user" | "assistant"; text: string }[];
  base?: string; source?: CreatorLearningSource; plan?: SkillPlan; ready: boolean; folder?: string; audit?: string; costUsd: number | null;
};
export type DraftRequest = { action: "read" } | { action: "discard" | "save"; revision: number } |
  { action: "turn"; revision: number; message: string; base?: string; source?: CreatorLearningSource } |
  { action: "activate"; revision: number; assistantRevision: number };

export type LearningProblem = { line: number; reason: string };
export function skillDraft(request: DraftRequest): Promise<SkillDraft>;
export function skillDraft(request: { action: "inspect"; source: CreatorLearningSource }): Promise<{ problems: LearningProblem[] }>;
export async function skillDraft(request: DraftRequest | { action: "inspect"; source: CreatorLearningSource }) {
  const response = await fetch(ORG_API + "/skill-creator", {
    method: "POST", cache: "no-store", headers: { "content-type": "application/json" }, body: JSON.stringify(request),
  });
  if (!response.ok) throw await decodeApiError(response);
  return response.json();
}
