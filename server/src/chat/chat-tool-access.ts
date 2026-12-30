import { randomUUID } from "node:crypto";
import type { CliEvent, CliToolResult } from "./chat-protocol.js";

const statuses = ["connected", "pending", "failed", "needs-auth", "disabled", "unknown"] as const;
type Service = { name: string; status: typeof statuses[number] };
export interface ToolAccess {
  restricted: boolean;
  tools?: string[];
  services?: Service[];
  skills?: string[];
  plugins?: string[];
  last?: { name: string; outcome: "requested" | "denied" | "succeeded" | "failed" };
  partial?: boolean;
}

const label = (s: unknown): s is string =>
  typeof s === "string" && /^[\p{L}\p{N}_][\p{L}\p{N}_.: -]{0,95}$/u.test(s) && !s.includes("..");
const record = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);

// Never forward connector configs, errors, paths, parameters or descriptions.
export function inventory(raw: Record<string, unknown>): Partial<ToolAccess> {
  const result: Partial<ToolAccess> = {};
  for (const field of ["tools", "plugins", "skills", "services"] as const) {
    const values = raw[field === "services" ? "mcp_servers" : field];
    if (values === undefined) continue;
    if (!Array.isArray(values)) { result.partial = true; continue; }
    const names = new Map<string, Service["status"]>();
    for (const item of values) {
      const name = record(item) ? item.name : item;
      if (!label(name)) { result.partial = true; continue; }
      if (names.has(name)) continue;
      if (names.size >= (field === "tools" ? 128 : 48)) { result.partial = true; break; }
      names.set(name, statuses.find(s => record(item) && item.status === s) ?? "unknown");
    }
    if (field === "services") result.services = Array.from(names, ([name, status]) => ({ name, status }));
    else result[field] = [...names.keys()];
  }
  return result;
}

type Init = Extract<CliEvent, { kind: "init" }>;
type Answer = Extract<CliEvent, { kind: "control_response" }>;

/** Observations of one running process, never a permission or an ownership check. */
export class SessionTools {
  private value?: ToolAccess;
  private calls = new Map<string, string>();
  private requests = new Map<string, string>();
  private statusId?: string;
  private send?: (line: string) => void;
  private restricted = false;
  constructor(private readonly notify: () => void) {}

  meta() { return this.value ? { toolAccess: this.value } : {}; }

  private change(next?: ToolAccess) {
    if (JSON.stringify(next) === JSON.stringify(this.value)) return;
    this.value = next;
    this.notify();
  }

  reset(restricted = false, send?: (line: string) => void) {
    this.restricted = restricted;
    this.send = send;
    this.statusId = undefined;
    this.calls.clear();
    this.requests.clear();
    this.change();
  }

  init(event: Init) {
    this.statusId = undefined;
    const fields = event.inventory ?? inventory({ tools: event.tools });
    this.value = this.restricted ? { restricted: true } : { ...this.value, ...fields, restricted: false };
    // The reducer emits confirmed model and mode immediately after init.
    if (this.value.services?.some(s => s.status === "pending")) this.refresh();
  }

  private refresh() {
    if (!this.send || this.restricted) return;
    this.statusId = randomUUID();
    try { this.send(this.statusId); }
    catch { this.statusId = undefined; } // discovery is optional
  }

  answer(event: Answer) {
    if (!this.statusId || this.statusId !== event.requestId || !this.value) return false;
    this.statusId = undefined;
    const servers = event.response?.mcpServers;
    if (event.ok && Array.isArray(servers)) {
      this.change({ ...this.value, ...inventory({ mcp_servers: servers }) });
    }
    return true;
  }

  private observe(name: string, outcome: NonNullable<ToolAccess["last"]>["outcome"], references: string[] = []) {
    if (!this.value || this.restricted || !label(name)) return;
    const fields = inventory({ tools: [name, ...references, ...(this.value.tools ?? [])] });
    this.change({ ...this.value, ...fields, last: { name, outcome } });
  }

  call(id: string, name: string) {
    if (!this.value || !id || !label(name) || this.calls.has(id) || this.calls.size >= 128) return;
    this.calls.set(id, name);
    this.observe(name, "requested");
  }

  request(requestId: string, name: string, id?: string) {
    if (!this.value || !label(name)) return;
    if (id && this.calls.get(id) === name && this.requests.size < 128) this.requests.set(requestId, id);
    this.observe(name, "requested");
  }

  denied(requestId: string, name: string) {
    const id = this.requests.get(requestId);
    if (id) this.calls.delete(id);
    this.requests.delete(requestId);
    this.observe(name, "denied");
  }

  result(r: CliToolResult) {
    const name = this.calls.get(r.toolUseId);
    if (!name) return;
    this.calls.delete(r.toolUseId);
    this.observe(name, r.isError ? "failed" : "succeeded", name === "ToolSearch" && !r.isError ? r.references : []);
  }

  finish() {
    this.calls.clear();
    this.requests.clear();
    if (this.value?.services?.length) this.refresh();
  }
}
