import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { ownsAutonomousCampaign } from "./autonomous-session-owner.js";

// @covers FR-01.74/AC04
it("recognises the canonical campaign lock owner and not another session or a sub-iterate worktree", () => {
  const root = mkdtempSync(join(tmpdir(), "campaign-owner-"));
  try {
    const lock = (worktree: string, data: string) => {
      const dir = join(root, ".worktrees", worktree, ".shipwright");
      mkdirSync(dir, { recursive: true });
      const file = join(dir, "campaign_session.lock.json");
      writeFileSync(file, data);
      return file;
    };
    lock("campaign-demo--U1", '{"session_id":"unrelated"}');
    lock("campaign-broken", "{");
    const held = lock("campaign-demo", '{"session_id":"owner","last_touch":0,"acquired_at":0}');
    expect(ownsAutonomousCampaign(root, "owner")).toBe(true);
    expect(ownsAutonomousCampaign(root, "unrelated")).toBe(false);
    rmSync(held);
    expect(ownsAutonomousCampaign(root, "owner")).toBe(false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// @covers FR-01.74/AC04
it("rejects oversized campaign locks and directories at the lock path", () => {
  const root = mkdtempSync(join(tmpdir(), "campaign-owner-"));
  try {
    const dir = join(root, ".worktrees", "campaign-demo", ".shipwright");
    mkdirSync(dir, { recursive: true });
    const file = join(dir, "campaign_session.lock.json");
    const owner = '{"session_id":"owner"}';
    writeFileSync(file, owner.padEnd(4096));
    expect(ownsAutonomousCampaign(root, "owner")).toBe(true);
    writeFileSync(file, owner.padEnd(4097));
    expect(ownsAutonomousCampaign(root, "owner")).toBe(false);
    rmSync(file);
    mkdirSync(file);
    expect(ownsAutonomousCampaign(root, "owner")).toBe(false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
