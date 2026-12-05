/*
 * LeadCard.fixtures.ts - the shared setup of LeadCard.test and its split-off parts (pure move, nothing edited).
 */
import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { vi, afterEach } from "vitest";
import type { LeadRosterEntry } from "../../lib/orgApi";

export function makeWrapper() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  };
}

export const UNMEASURED_LEAD: LeadRosterEntry = {
  leadId: "acme-lead",
  domain: "acme",
  name: "Acme Lead",
  reportsTo: null,
  skill: "acme-lead",
  stage: "watches",
  status: "active",
  role: { measured: false },
  now: { state: "not-measured" },
  cadence: { measured: false },
  usage: { leadId: "acme-lead", measured: false },
  register: { leadId: "acme-lead", status: "clear" },
};

afterEach(() => {
  vi.unstubAllGlobals();
});
