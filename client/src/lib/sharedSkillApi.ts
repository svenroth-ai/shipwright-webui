import { ApiError, decodeApiError } from "./externalApi";
import { ORG_API } from "./orgApi";

export interface SharedSkillRef {
  name: string;
  sha256: string;
}
export interface SharedSkillSnapshot {
  available: SharedSkillRef[];
  assigned: Array<
    SharedSkillRef & { status: "current" | "changed" | "missing" | "ambiguous" | "unavailable" }
  >;
  truncated: boolean;
  processOutline: string[];
  rev?: number;
}

export const sharedSkillKey = (id?: string) => ["assistant-shared-skills", id ?? "new"] as const;
const endpoint = (id?: string) =>
  id ? `${ORG_API}/leads/${encodeURIComponent(id)}/skill-references` : `${ORG_API}/skill-references`;
export async function fetchSharedSkills(id?: string): Promise<SharedSkillSnapshot | null> {
  const response = await fetch(endpoint(id), {
    method: "POST",
    cache: "no-store",
    headers: { "content-type": "application/json" },
    body: "{}",
  });
  if (!response.ok) {
    const error = await decodeApiError(response);
    if (error instanceof ApiError && error.code === "shared_skills_unavailable") return null;
    throw error;
  }
  return (await response.json()) as SharedSkillSnapshot;
}
export async function saveSharedSkills(
  id: string,
  rev: number,
  sharedSkills: SharedSkillRef[],
): Promise<void> {
  const response = await fetch(endpoint(id) + "/save", {
    method: "POST",
    cache: "no-store",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ rev, sharedSkills }),
  });
  if (!response.ok) throw await decodeApiError(response);
}
