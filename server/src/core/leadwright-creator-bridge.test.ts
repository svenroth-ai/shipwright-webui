import { afterEach, expect, it, vi } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { LeadwrightCreatorBridge } from "./leadwright-creator-bridge.js";

const cleanup: (() => Promise<unknown> | void)[] = [];
afterEach(async () => { while (cleanup.length) await cleanup.pop()?.(); vi.unstubAllEnvs(); });
function fixture(version = 1) {
  const root = mkdtempSync(path.join(tmpdir(), "creator-bridge-"));
  cleanup.push(() => rmSync(root, { recursive: true, force: true }));
  const checkout = path.join(root, "checkout");
  const leads = path.join(root, "leads");
  const secrets = path.join(root, "secrets");
  for (const dir of [path.join(checkout, "bin"), leads, secrets]) mkdirSync(dir, { recursive: true });
  const config = path.join(leads, "daemon-config.json");
  const secretFile = path.join(secrets, "operator.secret");
  writeFileSync(config, JSON.stringify({ leadsRoot: leads, secretsDir: secrets }));
  writeFileSync(secretFile, "a".repeat(43));
  vi.stubEnv("LEADWRIGHT_DAEMON_CONFIG", config);
  writeFileSync(path.join(checkout, "bin", "leadwright.mjs"), `import readline from 'node:readline';
    const args=process.argv.slice(2);
    if (args[0]==='contract') { console.log(JSON.stringify({contractVersion:2,ok:true,command:'contract',secretsContractVersion:2,creatorChatVersion:1,creatorConversationVersion:${version},commands:['skill creator --stdin']})); }
    else if (JSON.stringify(args.slice(0,5))===JSON.stringify(['skill','creator','--stdin','--bridge','--config'])) {
      let count=0;
      for await (const line of readline.createInterface({input:process.stdin})) {
        const row=JSON.parse(line); count++;
        if(row.creator.message==='break') { process.exit(2); }
        console.error('LW_CREATOR '+JSON.stringify({type:'system',subtype:'status',status:'chatting',ignored:row.operatorSecret}));
        console.log(JSON.stringify({contractVersion:2,ok:true,command:'skill creator',creator:{revision:row.creator.revision+1,count,pid:process.pid,echo:row.creator.message,redacted:row.operatorSecret}}));
      }
    } else { process.exit(2); }`);
  const bridge = new LeadwrightCreatorBridge(checkout, leads);
  cleanup.push(() => bridge.close());
  return { bridge, secretFile, config, leads };
}
const request = (revision: number, message = "Discuss") => ({ action: "nativeTurn", mode: "chat", revision, message });

// @covers FR-01.84
it("runs multiple NDJSON turns on the same process, scrubs the secret and revalidates rotation", async () => {
  const { bridge, secretFile } = fixture();
  const lines: string[] = [];
  const first = await bridge.chat(request(1), line => lines.push(line));
  const second = await bridge.chat(request(2), line => lines.push(line));
  expect(first?.creator).toMatchObject({ revision: 2, count: 1 });
  expect(second?.creator).toMatchObject({ revision: 3, count: 2, pid: (first?.creator as { pid: number }).pid });
  expect(JSON.stringify(first)).not.toContain("a".repeat(43));
  expect(lines.join(" ")).not.toContain("a".repeat(43));
  writeFileSync(secretFile, "b".repeat(43));
  const rotated = await bridge.chat(request(3), line => lines.push(line));
  expect(rotated?.creator).toMatchObject({ count: 1, revision: 4 });
  expect(rotated?.creator).not.toMatchObject({ pid: (first?.creator as { pid: number }).pid });
  expect(await bridge.close()).toBe(true);
});

// @covers FR-01.84
it("refuses an old capability without starting a bridge", async () => {
  const { bridge } = fixture(0);
  expect(await bridge.chat(request(1), () => undefined)).toBeNull();
});

// @covers FR-01.84
it("never replays an uncertain failed request and can be explicitly started again after exit", async () => {
  const { bridge } = fixture();
  const broken = await bridge.chat(request(1, "break"), () => undefined);
  expect(broken).toBeNull();
  const next = await bridge.chat(request(1, "New input"), () => undefined);
  expect(next?.creator).toMatchObject({ count: 1, echo: "New input" });
});

// @covers FR-01.84
it("does not dispatch a cancelled startup", async () => {
  const { bridge } = fixture();
  const controller = new AbortController();
  controller.abort();
  expect(await bridge.chat(request(1), () => undefined, controller.signal)).toBeNull();
  const first = await bridge.chat(request(1), () => undefined);
  expect(first?.creator).toMatchObject({ count: 1 });
});
