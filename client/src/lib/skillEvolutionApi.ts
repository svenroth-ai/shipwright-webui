import { ApiError, decodeApiError } from "./externalApi";
import { ORG_API } from "./orgApi";

export const isReusableSkillVersion = (name: string) => /^lw-version-[a-f0-9]{24}$/.test(name);
export type EvolutionLearning = { line: number; hash: string };
export type EvolutionRequest = { action: "status" } | ({ action: "prepare" } & EvolutionLearning) |
  { action: "activate" | "rollback"; token: string };
export type EvolutionVersion = EvolutionLearning & {
  audit?: string; token: string; title: string; summary: string;
  changes: { path: string; before: string | null; after: string | null }[];
  checks: string[]; examples: { input: string; expected: string }[];
};
export type EvolutionView = { skill: string; affected: string[]; draft?: EvolutionVersion; current?: EvolutionVersion; message?: string };

export async function skillEvolution(id: string, request: EvolutionRequest): Promise<EvolutionView> {
  const response = await fetch(ORG_API + "/leads/" + encodeURIComponent(id) + "/skill/evolve", {
    method: "POST", cache: "no-store", headers: { "content-type": "application/json" }, body: JSON.stringify(request),
  });
  if (!response.ok) throw await decodeApiError(response);
  const view = await response.json();
  if (!view || typeof view.skill !== "string" || !Array.isArray(view.affected)) throw new ApiError("leadwright_reply_invalid", 502, {});
  return view;
}
