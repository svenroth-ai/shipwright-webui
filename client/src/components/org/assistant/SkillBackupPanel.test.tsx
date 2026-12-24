import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { SkillBackupPanel } from "./SkillBackupPanel";

const token = "a".repeat(64);
const original = { skill: "planner", affected: ["planner", "writer"], backupDirectory: "C:/fixture/.env.leadwright-skill-backup-example", token };
const read = { action: "status" };
const restore = { action: "restore", token };

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function fixture(responses: Response[]) {
  const calls: unknown[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    if (url.endsWith("/org-chart")) return Response.json({ leads: { planner: { name: "Planner" }, writer: { name: "Writer" } } });
    expect(url).toBe("/api/org/leads/planner/skill/backup");
    calls.push(JSON.parse(String(init.body)));
    const reply = responses.shift();
    if (!reply) throw new Error("Unexpected backup request");
    return reply;
  }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><SkillBackupPanel assistantId="planner" skill="planner" /></QueryClientProvider>);
  return { calls, user: userEvent.setup() };
}

const restoreButton = () => screen.findByRole("button", { name: "Restore previous instructions" });
const confirmation = () => screen.findByTestId("skill-backup-restore");

// @covers FR-01.81
it("only restores after confirming which assistants the exact backup affects", async () => {
  const { calls, user } = fixture([Response.json(original), Response.json({ ...original, token: null })]);
  expect(calls).toEqual([]);
  await user.click(screen.getByText("Skill backup"));
  await user.click(await restoreButton());
  const dialog = await confirmation();
  expect(dialog).toHaveTextContent("Planner, Writer");
  await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
  expect(calls).toEqual([read]);
  await user.click(await restoreButton());
  await user.click(within(await confirmation()).getByRole("button", { name: "Restore instructions" }));
  expect(await screen.findByText("Previous instructions restored.")).toBeVisible();
  expect(calls).toEqual([read, restore]);
  expect(screen.queryByRole("button", { name: "Restore previous instructions" })).toBeNull();
});

// @covers FR-01.81
it("rechecks unavailable status and does not repeat an uncertain restore", async () => {
  const { calls, user } = fixture([Response.json({ error: "skill_backup_update_needed" }, { status: 503 }),
    Response.json(original), Response.json({ error: "failed", outcomeUnknown: true }, { status: 502 }),
    Response.json({ ...original, token: null })]);
  await user.click(screen.getByText("Skill backup"));
  await user.click(await screen.findByRole("button", { name: "Check backup again" }));
  await user.click(await restoreButton());
  await user.click(within(await confirmation()).getByRole("button", { name: "Restore instructions" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("The restore result could not be confirmed.");
  expect(await screen.findByText("There is no backup that matches the current instructions.")).toBeVisible();
  expect(calls).toEqual([read, read, restore, read]);
  expect(screen.queryByRole("button", { name: "Restore previous instructions" })).toBeNull();
});
