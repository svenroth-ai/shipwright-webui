import { ApiError, decodeApiError } from "./externalApi";
import { ORG_API } from "./orgApi";

export type ImprovementScope = "personal" | "shared";
type Source = "skill" | "learning";
type Kind = "code" | "configuration" | "guidance" | "intent" | "approval" | "review";
type Coordinates = { line: number; hash: string };
export type ImprovementTarget = { source: "skill" } | ({ source: "learning" } & Coordinates);
export type ImprovementProgram = { code: string; tests: { input: string; expected: boolean }[] };
export type ImprovementAssessment = { state: "ready" | "unavailable" | "budget" | "pending"; message: string; cached: boolean };

export type ImprovementSuggestion = Coordinates & {
  kind: Kind; title: string; reason: string; change: string; source: Source; scope: ImprovementScope; token?: string;
  question?: string; verification?: string; program?: ImprovementProgram;
};
export type ImprovementDrift = "skill-edited" | "skill-replaced" | "owners-changed";
export type ActiveImprovement = { title: string; scope: ImprovementScope; token: string; affected: string[]; drift?: ImprovementDrift[] };
export type ImprovementView = {
  skill: string; affected: string[]; suggestions: ImprovementSuggestion[]; active: ActiveImprovement[]; assessment?: ImprovementAssessment;
};
export type ImprovementWrite = ({ action: "apply"; source: Source } & Coordinates | { action: "undo" }) & {
  scope: ImprovementScope; token: string;
};
export type LearningAssessmentRequest = { action: "assess"; source: "learning"; scope: ImprovementScope } & Coordinates;

export type ImprovementRequest = { action: "status" } | LearningAssessmentRequest |
  ({ action: "preview"; scope: ImprovementScope } & (ImprovementTarget | ({ source: "skill" } & Coordinates))) | ImprovementWrite;

export const improvementKey = (id: string) => ["org", "skill-improvement", id] as const;

export async function skillImprovement(id: string, body: ImprovementRequest, signal?: AbortSignal): Promise<ImprovementView> {
  const response = await fetch(ORG_API + "/leads/" + encodeURIComponent(id) + "/skill/improve", {
    method: "POST", cache: "no-store", signal,
    headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  });
  if (!response.ok) throw await decodeApiError(response);
  const value: ImprovementView | null = await response.json().catch(() => null);
  if (!value || typeof value.skill !== "string" || !Array.isArray(value.affected) ||
      !Array.isArray(value.suggestions) || !Array.isArray(value.active)) {
    throw new ApiError("leadwright_reply_invalid", 502, { outcomeUnknown: true });
  }
  return value;
}

// Keep one assessment at a time per browser. Once dispatched, let it settle
// into the query cache even if the operator navigates away.
let assessmentTail: Promise<unknown> = Promise.resolve();
export function assessLearning(id: string, request: LearningAssessmentRequest): Promise<ImprovementView> {
  const result = assessmentTail.then(() => skillImprovement(id, request));
  assessmentTail = result.catch(() => undefined);
  return result;
}
