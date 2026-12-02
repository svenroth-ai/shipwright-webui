import { describe, it, expect, vi, afterEach } from "vitest";

import { fetchDomains } from "./domainsApi";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("fetchDomains", () => {
  it("GETs /api/org/domains", async () => {
    const fetchSpy = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ domains: ["billing"], unclaimedCounts: { billing: 3 } }),
    });
    vi.stubGlobal("fetch", fetchSpy);
    const result = await fetchDomains();
    expect(fetchSpy).toHaveBeenCalledWith("/api/org/domains", expect.objectContaining({ cache: "no-store" }));
    expect(result).toEqual({ domains: ["billing"], unclaimedCounts: { billing: 3 } });
  });
});
