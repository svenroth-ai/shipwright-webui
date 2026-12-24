import { ApiError, decodeApiError } from "./externalApi";
import { ORG_API } from "./orgApi";

export type PrincipalDraft = { revision: string | null; before: string; after: string };
export type PrincipalView = PrincipalDraft & { approved: string };

export async function principalDocument(draft?: PrincipalDraft, document: "profile" | "conventions" = "profile"): Promise<PrincipalView> {
  const result = await fetch(ORG_API + (document === "profile" ? "/sharedprofile" : "/conventions"), {
    cache: "no-store",
    ...(draft && { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(draft) }),
  });
  if (!result.ok) throw await decodeApiError(result);
  const view = await result.json();
  if (!view || !(view.revision === null || typeof view.revision === "string") ||
      typeof view.before !== "string" || typeof view.approved !== "string" || typeof view.after !== "string") {
    throw new ApiError("principal_unavailable", 503, {});
  }
  return view;
}
