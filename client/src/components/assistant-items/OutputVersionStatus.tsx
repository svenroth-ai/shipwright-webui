import { useQuery } from "@tanstack/react-query";
import { decodeApiError } from "../../lib/externalApi";
import { ORG_API } from "../../lib/orgApi";
import type { AssistantItemView } from "../../lib/itemsApi";
import type { WorkIntegrity } from "../../lib/workApi";

export function useOutputVersion(item: AssistantItemView) {
  const version = item.outputVersion;
  const query = useQuery({
    queryKey: ["item-output-version", item.itemId, item.rev, version?.sha256],
    enabled: !!version,
    retry: false,
    queryFn: async () => {
      const response = await fetch(`${ORG_API}/items/${encodeURIComponent(item.itemId)}/output-version`, {
        method: "POST",
        cache: "no-store",
        headers: { "content-type": "application/json" },
        body: "{}",
      });
      if (!response.ok) throw await decodeApiError(response);
      return (await response.json()) as { integrity: WorkIntegrity; usable: boolean; sha256: string };
    },
  });
  const current = version && query.data?.sha256 === version.sha256 ? query.data?.integrity : undefined;
  const approvalBlocked =
    !!version &&
    (query.isFetching || query.isError || !current || !["current", "reference"].includes(current));
  return { query, current, approvalBlocked };
}

export function OutputVersionStatus({
  item,
  verification,
}: {
  item: AssistantItemView;
  verification: ReturnType<typeof useOutputVersion>;
}) {
  const version = item.outputVersion;
  if (!version) return null;
  const { query, current } = verification;
  const status = query.isPending
    ? "Checking the submitted content…"
    : query.isError || !current
      ? "The current content could not be verified."
      : current === "current"
        ? "The file matches the submitted version."
        : current === "reference"
          ? "Reference only. File contents are not verified."
          : current === "changed"
            ? "The file changed. A new submission is needed."
            : "Content verification is unavailable.";
  return (
    <div className="detail-section">
      <h3 className="detail-title">Submitted version</h3>
      <p className="detail-text">
        {version.kind === "file" ? "File" : "Reference"} · {version.sha256.slice(0, 8)} ·{" "}
        {version.bytes.toLocaleString()} bytes
      </p>
      <p className="detail-text" role="status">
        {status}
      </p>
      <button
        className="btn-outline btn-row-level"
        type="button"
        disabled={query.isFetching}
        onClick={() => void query.refetch()}
      >
        Check version
      </button>
      <p className="detail-text">Leadwright checks the exact submitted content again when you decide.</p>
    </div>
  );
}
