import { spawn, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { checkLeadwrightCliContract, LEADWRIGHT_CLI_CONTRACT_VERSION, LEADWRIGHT_SECRETS_CONTRACT_VERSION, leadwrightCliEntry, type LeadwrightCliReply } from "./leadwright-cli-client.js";
import { checkLeadwrightConfigAgreement, leadwrightChildEnv } from "./leadwright-cli-env.js";
import { readOperatorSecret } from "./leadwright-operator-secret.js";
import { leadwrightSpawnOptions, DEFAULT_LEADWRIGHT_MAX_OUTPUT_BYTES } from "./leadwright-process.js";
import { treeKill } from "./preview-child-lifecycle.js";

const IDLE_MS = 125_000;
const TURN_MS = 405_000;
type Turn = { resolve: (reply: LeadwrightCliReply | null) => void; secret: string; onLine: (line: string) => void; bytes: number; timer: ReturnType<typeof setTimeout> };

/** Owns a single, authenticated NDJSON creator process. The CLI still admits and accounts for every turn. */
export class LeadwrightCreatorBridge {
  private child?: ChildProcess;
  private fingerprint?: string;
  private pending?: Turn;
  private closing?: Promise<boolean>;
  private blocked = false;
  private idle?: ReturnType<typeof setTimeout>;
  private stdout = "";
  private stderr = "";

  constructor(private readonly checkoutRoot: string, private readonly leadsRoot: string) {}

  async chat(request: Record<string, unknown>, onLine: (line: string) => void, signal?: AbortSignal): Promise<LeadwrightCliReply | null> {
    if (signal?.aborted || this.blocked || this.pending || request.action !== "nativeTurn" || request.mode !== "chat") return null;
    const options = { leadsRoot: this.leadsRoot };
    const contract = await checkLeadwrightCliContract(this.checkoutRoot, options);
    if (contract.kind !== "ok" || contract.reply.secretsContractVersion !== LEADWRIGHT_SECRETS_CONTRACT_VERSION ||
      contract.reply.creatorChatVersion !== 1 || contract.reply.creatorConversationVersion !== 1 ||
      !Array.isArray(contract.reply.commands) || !contract.reply.commands.includes("skill creator --stdin")) return null;
    const env = leadwrightChildEnv(options);
    const agreement = checkLeadwrightConfigAgreement({ checkoutRoot: this.checkoutRoot, leadsRoot: this.leadsRoot, childEnv: env });
    if (!agreement.ok || !agreement.configPath) return null;
    const secret = readOperatorSecret({ env: { ...process.env, LEADWRIGHT_LEADS_ROOT: this.leadsRoot, LEADWRIGHT_DAEMON_CONFIG: agreement.configPath } });
    if (!secret.ok) return null;
    let fingerprint: string;
    try { fingerprint = createHash("sha256").update(agreement.configPath).update(readFileSync(agreement.configPath)).update(secret.secret).digest("hex"); } catch { return null; }
    const line = JSON.stringify({ operatorSecret: secret.secret, creator: request }) + "\n";
    if (Buffer.byteLength(line, "utf8") > 1024 * 1024) return null;
    if (this.pending) return null;
    if (this.child && fingerprint !== this.fingerprint && !await this.close()) return null;
    if (this.closing && !await this.closing) return null;
    if (signal?.aborted || this.blocked) return null;
    if (!this.child) this.launch(agreement.configPath, env, fingerprint);
    const child = this.child;
    if (!child?.stdin || this.pending) return null;
    clearTimeout(this.idle);
    return new Promise(resolve => {
      const timer = setTimeout(() => this.fail(child), TURN_MS);
      this.pending = { resolve, secret: secret.secret, onLine, bytes: 0, timer };
      child.stdin!.write(line, error => { if (error) this.fail(child); });
    });
  }

  /** Close an idle bridge before another CLI action, never end an active turn on navigation. */
  async close(): Promise<boolean> {
    if (this.pending || this.blocked) return false;
    clearTimeout(this.idle);
    if (this.closing) return this.closing;
    const child = this.child;
    if (!child) return true;
    this.closing = new Promise<boolean>(resolve => {
      const timer = setTimeout(() => { this.fail(child); resolve(false); }, 5_000);
      child.once("close", () => { clearTimeout(timer); this.closing = undefined; resolve(true); });
      child.stdin?.end();
    });
    return this.closing;
  }

  private launch(configPath: string, env: NodeJS.ProcessEnv, fingerprint: string): void {
    const spec = { command: process.execPath, args: [leadwrightCliEntry(this.checkoutRoot), "skill", "creator", "--stdin", "--bridge", "--config", configPath], cwd: this.checkoutRoot, env };
    const child = spawn(spec.command, spec.args, leadwrightSpawnOptions(spec));
    this.child = child;
    this.fingerprint = fingerprint;
    this.stdout = this.stderr = "";
    child.stdout?.setEncoding("utf8").on("data", (chunk: string) => this.collect(child, "stdout", chunk));
    child.stderr?.setEncoding("utf8").on("data", (chunk: string) => this.collect(child, "stderr", chunk));
    child.stdin?.on("error", () => this.fail(child));
    child.on("error", () => this.fail(child));
    child.on("close", () => {
      if (this.child !== child) return;
      this.child = undefined;
      this.fingerprint = undefined;
      this.blocked = false;
      this.settle(null);
    });
  }

  private collect(child: ChildProcess, stream: "stdout" | "stderr", chunk: string): void {
    if (child !== this.child) return;
    const turn = this.pending;
    if (!turn) { if (stream === "stdout" && chunk.trim()) this.fail(child); return; }
    turn.bytes += Buffer.byteLength(chunk);
    if (turn.bytes > DEFAULT_LEADWRIGHT_MAX_OUTPUT_BYTES) { this.fail(child); return; }
    const lines = (this[stream] + chunk).split("\n");
    this[stream] = lines.pop() ?? "";
    for (const line of lines) {
      const scrubbed = line.replaceAll(turn.secret, "[operator secret]");
      if (stream === "stderr") {
        if (scrubbed.startsWith("LW_CREATOR ")) turn.onLine(scrubbed.replace(/\r$/, ""));
        continue;
      }
      if (this.pending !== turn || this.stdout.trim() || lines.length !== 1) { this.fail(child); return; }
      let reply: LeadwrightCliReply;
      try { reply = JSON.parse(scrubbed); } catch { this.fail(child); return; }
      if (!reply || reply.contractVersion !== LEADWRIGHT_CLI_CONTRACT_VERSION || typeof reply.ok !== "boolean" || reply.command !== "skill creator") { this.fail(child); return; }
      this.settle(reply);
      this.idle = setTimeout(() => { void this.close(); }, IDLE_MS);
      this.idle.unref?.();
    }
  }

  private settle(reply: LeadwrightCliReply | null): void {
    if (!this.pending) return;
    const turn = this.pending;
    this.pending = undefined;
    clearTimeout(turn.timer);
    turn.resolve(reply);
  }

  private fail(child: ChildProcess): void {
    if (this.child !== child) return;
    if (this.blocked) return;
    this.blocked = true;
    // Bound the request while quarantining the child until its actual close.
    const settlement = setTimeout(() => { if (this.child === child) this.settle(null); }, 5_000);
    settlement.unref?.();
    if (child.pid !== undefined && child.exitCode === null && child.signalCode === null) {
      treeKill(child);
      const fallback = setTimeout(() => { if (this.child === child && child.exitCode === null && child.signalCode === null) child.kill(); }, 2_000);
      fallback.unref?.();
    } else {
      child.stdin?.destroy(); child.stdout?.destroy(); child.stderr?.destroy();
    }
  }
}
