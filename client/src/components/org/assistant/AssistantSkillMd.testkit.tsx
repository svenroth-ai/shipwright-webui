/*
 * AssistantSkillMd.testkit — the fake Command Center API the SKILL.md editor
 * tests run against: `skill` read, `skill/write` and the learnings list.
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, vi } from "vitest";

import { AssistantSkillMd } from "./AssistantSkillMd";
import { SKILL_MD_SAMPLES } from "../../../test/fixtures/skillMdSamples";

export const HASH = "a".repeat(64);
export const NEXT = "b".repeat(64);
export const FILE = SKILL_MD_SAMPLES.bomCrlf;

export const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

export const savedView = (extra: Record<string, unknown> = {}) => ({
  hash: NEXT,
  changed: true,
  warnings: [],
  check: { ran: true, reason: null, findings: [], underControl: true, changedSinceControl: true, superseded: false },
  ...extra,
});

export const LEARNINGS = {
  lines: [
    { line: 1, text: "Folded long ago.", hash: "h1", folded: true, valid: true },
    { line: 2, text: "Name the owner of every topic.", hash: "h2", folded: false, valid: true },
  ],
  unfolded: 1,
  listHash: "l",
  remind: false,
};

export interface FakeApi {
  /** Bodies of every `skill/write` POST. */
  writes: Array<{ skill: string; hash: string; text: string }>;
  fetch: ReturnType<typeof vi.fn>;
}

export function fakeApi(over: { skill?: () => Response; write?: () => Response; learnings?: () => Response } = {}): FakeApi {
  const writes: FakeApi["writes"] = [];
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/skill/write")) {
      writes.push(JSON.parse(String(init?.body)));
      return over.write ? over.write() : json(savedView());
    }
    if (url.endsWith("/skill")) return over.skill ? over.skill() : json({ skill: "planner", text: FILE, hash: HASH });
    if (url.endsWith("/learnings/list")) return over.learnings ? over.learnings() : json(LEARNINGS);
    return json({ error: "not_found" }, 404);
  });
  vi.stubGlobal("fetch", fetchMock);
  return { writes, fetch: fetchMock };
}

export async function openEditor() {
  const user = userEvent.setup();
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <AssistantSkillMd assistantId="planner" skill="planner" />
    </QueryClientProvider>,
  );
  await user.click(screen.getByTestId("assistant-skillmd-edit"));
  return user;
}

export async function surface(): Promise<HTMLTextAreaElement> {
  const el = (await screen.findByTestId("md-editor-raw")) as HTMLTextAreaElement;
  await vi.waitFor(() => expect(el.value).not.toBe(""));
  return el;
}
