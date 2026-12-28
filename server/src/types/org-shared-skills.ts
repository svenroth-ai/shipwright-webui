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
