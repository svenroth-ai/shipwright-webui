import { ApiError, decodeApiError } from "./externalApi";
import { ORG_API } from "./orgApi";

export type WorkIntegrity = "current" | "changed" | "unavailable" | "reference" | "legacy" | "unchecked";
export interface ReviewRule {
  reviewer: string;
  scope: "all" | "extensions" | "types";
  values: string[];
  brief: string;
}
export interface WorkReview {
  id: string;
  reviewer: string;
  required: boolean;
  brief: string;
  status: "pending" | "passed" | "changes" | "stale";
  feedback?: string;
  at: string;
  requestedAt?: string;
}
export interface WorkAssignment {
  id: string;
  owner: string;
  assignee: string;
  parent?: string;
  brief: string;
  status: "open" | "working" | "returned" | "blocked" | "closed";
  at: string;
  progress?: string;
  outputId?: string;
  messages: number;
  corrections: number;
  attempts: number;
  taskId?: string;
  itemId?: string;
  next?: string;
}
export interface WorkOutput {
  id: string;
  output: {
    assistant: string;
    name: string;
    status: "draft" | "proposed" | "approved" | "rejected";
    at: string;
    approvedBy?: string;
    reason?: string;
    resultType?: string;
    version?: { kind: "file" | "reference"; sha256: string; bytes: number };
  };
  integrity: WorkIntegrity;
  reviews: WorkReview[];
  blocked: string[];
  groupId: string;
  versionNumber: number;
  supersedes?: string;
  itemId?: string;
  next?: string;
  decidedAt?: string;
  decidedBy?: string;
}
export interface ProcessStep {
  assistant: string;
  capability: string;
  role: "create" | "check" | "advice" | "final";
  scope: "all" | "extensions" | "types";
  values: string[];
}
export interface ProcessCapability {
  assistant: string;
  skill: string;
  capabilities: { id: string; name: string }[];
}
export interface ProcessRun {
  id: string;
  owner: string;
  at: string;
  brief: string;
  status: "open" | "blocked" | "returned" | "closed";
  outputId?: string;
  next?: string;
  steps: (ProcessStep & {
    status: "pending" | "waiting" | "done" | "skipped" | "blocked" | "stale";
    at?: string;
    assignmentId?: string;
    outputId?: string;
    reviewId?: string;
    itemId?: string;
  })[];
}
export interface WorkSnapshot {
  assignments: WorkAssignment[];
  outputs: WorkOutput[];
  truncated: boolean;
  reviewRules: ReviewRule[];
  rev: number;
  workPlan?: ProcessStep[];
  planCurrent?: boolean;
  capabilities?: ProcessCapability[];
  runs?: ProcessRun[];
}

export const workKey = (id: string) => ["assistant-work", id] as const;
export async function fetchAssistantWork(id: string): Promise<WorkSnapshot | null> {
  const response = await fetch(`${ORG_API}/leads/${encodeURIComponent(id)}/work`, {
    method: "POST",
    cache: "no-store",
    headers: { "content-type": "application/json" },
    body: "{}",
  });
  if (!response.ok) {
    const error = await decodeApiError(response);
    if (error instanceof ApiError && error.code === "work_reviews_unavailable") return null;
    throw error;
  }
  return (await response.json()) as WorkSnapshot;
}

export async function saveReviewRules(id: string, rev: number, reviewRules: ReviewRule[]): Promise<void> {
  const response = await fetch(`${ORG_API}/leads/${encodeURIComponent(id)}/work/rules`, {
    method: "POST",
    cache: "no-store",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ rev, reviewRules }),
  });
  if (!response.ok) throw await decodeApiError(response);
}

export async function saveWorkPlan(id: string, rev: number, workPlan: ProcessStep[]): Promise<void> {
  const response = await fetch(`${ORG_API}/leads/${encodeURIComponent(id)}/work/plan`, {
    method: "POST",
    cache: "no-store",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ rev, workPlan }),
  });
  if (!response.ok) throw await decodeApiError(response);
}
