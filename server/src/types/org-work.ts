/* Canonical Work & reviews browser DTO. Mirrored in client/src/lib/workApi.ts. */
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
