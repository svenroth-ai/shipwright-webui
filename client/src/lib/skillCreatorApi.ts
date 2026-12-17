import { decodeApiError } from "./externalApi";
import { ORG_API } from "./orgApi";

export type SkillPlan = {
  name: string; intent: string; capabilities: string[]; scenarios: string[]; boundaries: string[]; instructions: string;
  step?: { name: string; config: Record<string, unknown>; transform: { code: string; tests: { input: string; expected: string }[] } };
};
export type SkillDraft = {
  revision: number; messages: { role: "user" | "assistant"; text: string }[];
  base?: string; plan?: SkillPlan; ready: boolean; folder?: string; audit?: string; costUsd: number | null;
};
export type DraftRequest = { action: "read" } | { action: "discard" | "save"; revision: number } |
  { action: "turn"; revision: number; message: string; base?: string };

export async function skillDraft(request: DraftRequest): Promise<SkillDraft> {
  const response = await fetch(ORG_API + "/skill-creator", {
    method: "POST", cache: "no-store", headers: { "content-type": "application/json" }, body: JSON.stringify(request),
  });
  if (!response.ok) throw await decodeApiError(response);
  return response.json();
}
