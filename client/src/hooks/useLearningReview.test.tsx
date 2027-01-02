import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useLearningReview } from "./useLearningReview";
import { durableReviewSession, parseSavedLearningReview } from "../lib/learningReviewApi";
import { readLocalReview, writeLocalReview, readDeviceReview, writeDeviceReview, type ReviewSession } from "../lib/learningReviewSession";

const id = "designer";
const references = Array.from({ length: 31 }, (_, index) => ({ id: `L${index + 1}`, fingerprint: index.toString(16).padStart(32, "0") }));
const local: ReviewSession = { conversationId: "11111111-1111-4111-8111-111111111111", references,
  review: { replyDigest: "c".repeat(32), open: true, chosen: ["L1"], recommendations: references.map(ref => ({ id: ref.id, action: "accept", reason: "Useful", topic: "Keyboard" })) } };
const partial = { ...local, references: references.slice(1), review: { ...local.review!, recommendations: local.review!.recommendations.slice(1), chosen: [] } };
const result = (revision = 0, session: ReviewSession | null = null, omitted = 0) => ({ revision, session: durableReviewSession(session), stale: !!omitted, omitted, conversationStarted: !!session });
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
const fetchMock = vi.fn();
function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderHook(() => useLearningReview(id), { wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> });
}
beforeEach(() => { sessionStorage.clear(); fetchMock.mockReset(); vi.stubGlobal("fetch", fetchMock); });
afterEach(() => vi.unstubAllGlobals());
it("explicitly imports legacy choices without sending approval and restores 30 exact recommendations on another client", async () => {
  writeLocalReview(id, local);
  fetchMock.mockResolvedValueOnce(json(result())).mockResolvedValueOnce(json(result(1, partial, 1)));
  const first = mount();
  await waitFor(() => expect(first.result.current.canImport).toBe(true));
  expect(fetchMock).toHaveBeenCalledTimes(1);
  await act(() => first.result.current.migrate());
  const request = JSON.parse(fetchMock.mock.calls[1][1].body);
  expect(request).toMatchObject({ action: "reviewSave", revision: 0, assistantId: id, importLegacy: true });
  expect(request.session.review).not.toHaveProperty("chosen");
  await waitFor(() => expect(first.result.current.session?.references).toHaveLength(30));
  expect(readLocalReview(id)).toBeUndefined();
  first.unmount(); sessionStorage.clear();
  fetchMock.mockResolvedValueOnce(json(result(1, partial, 1)));
  const fresh = mount();
  await waitFor(() => expect(fresh.result.current.session?.review?.recommendations).toHaveLength(30));
  expect(fresh.result.current.session?.review?.chosen).toEqual([]);
  expect(fresh.result.current.data?.omitted).toBe(1);
  expect(fresh.result.current.canImport).toBe(false);
});
it("does not resurrect a cleared review, keeps original on concurrent import or unavailable storage", async () => {
  writeLocalReview(id, local);
  fetchMock.mockResolvedValueOnce(json(result())).mockResolvedValueOnce(json({ error: "conflict" }, 409)).mockResolvedValueOnce(json(result(2)));
  const original = mount();
  await waitFor(() => expect(original.result.current.canImport).toBe(true));
  await act(() => original.result.current.migrate());
  await waitFor(() => expect(original.result.current.saveError).toBe(true));
  expect(readLocalReview(id)).toEqual(local);
  await act(async () => { await original.result.current.readLatest(); });
  await waitFor(() => expect(original.result.current.canImport).toBe(false));
  expect(original.result.current.session).toBeNull();
  original.unmount();
  fetchMock.mockResolvedValueOnce(json({ error: "unavailable" }, 503));
  const offline = mount();
  await waitFor(() => expect(offline.result.current.error).toBe(true));
  expect(readLocalReview(id)).toEqual(local);
});
it("rejects malformed responses and never inherits selection", () => {
  expect(parseSavedLearningReview(result(1, local)).session?.review?.chosen).toEqual([]);
  expect(() => parseSavedLearningReview({ ...result(), omitted: 101 })).toThrow();
  expect(() => parseSavedLearningReview({ ...result(), session: { references: [] } })).toThrow();
});

it("keeps local unsent edits for unchanged references at the same revision only", () => {
  const edited={...local,review:{...local.review!,chosen:["L1","L2"],recommendations:local.review!.recommendations.map(row=>row.id==="L2"?{...row,reason:"Edited on this device"}:row)}};
  writeDeviceReview(id,1,edited);
  const restored=readDeviceReview(id,1,partial);
  expect(restored?.review?.chosen).toEqual(["L2"]);
  expect(restored?.review?.recommendations[0].reason).toBe("Edited on this device");
  expect(readDeviceReview(id,2,partial)).toBeUndefined();
  expect(readDeviceReview(id,1,{...partial,references:[{...partial.references[0],fingerprint:"f".repeat(32)}]})).toBeUndefined();
});
