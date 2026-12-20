/*
 * chat-fixture-sanitize.ts — turns lines the real CLI printed into fixtures that
 * carry no machine data (FR-01.86, E-19): placeholder paths, synthetic UUIDs,
 * trimmed text and lists. Used by the live contract test when it records, and
 * by a unit test that guards every committed fixture.
 */
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const DRIVE_PATH_RE = /(?<![A-Za-z0-9])[A-Za-z]:[\\/]{1,2}[A-Za-z0-9_.$-][^\s"'<>|]*/g;
const USER_PATH_RE = /(?:\/home|\/Users)\/[^\s"'<>|/]+/g;
/** A message id of the API (`msg_...`). A secret scanner reads the recorded value as a key, so fixtures carry a counter. */
const MESSAGE_ID_RE = /msg_[A-Za-z0-9]{16,}/g;
const MAX_STRING = 400;
const MAX_LIST = 3;
/** Fields that only describe the operator's machine or setup. */
const TRIMMED_LISTS = new Set(["tools", "mcp_servers", "slash_commands", "agents", "skills", "plugins", "commands", "output_style"]);

export interface SanitizeOptions {
  /** Real folders to replace with `/work/project`, any slash style. */
  workDirs: string[];
  /** Other machine folders (temp, home) to replace with `/home/user`. */
  otherDirs?: string[];
  /** Words that name the operator (user name parts); replaced by `user`, case-insensitive. */
  redactWords?: string[];
}

export function createSanitizer(opts: SanitizeOptions): (line: string) => string | null {
  const uuids = new Map<string, string>();
  const synthetic = (real: string): string => {
    const key = real.toLowerCase();
    let v = uuids.get(key);
    if (v === undefined) {
      v = `00000000-0000-4000-8000-${String(uuids.size + 1).padStart(12, "0")}`;
      uuids.set(key, v);
    }
    return v;
  };
  const messageIds = new Map<string, string>();
  const messageId = (real: string): string => messageIds.get(real) ?? messageIds.set(real, `msg_${String(messageIds.size + 1).padStart(20, "0")}`).get(real)!;
  const forms = (dirs: string[], to: string) => dirs.flatMap((d) => [d, d.replace(/\\/g, "/"), d.replace(/\\/g, "\\\\")]).filter((d) => d.length > 3).map((d) => [d, to] as const);
  const dirForms = [...forms(opts.workDirs, "/work/project"), ...forms(opts.otherDirs ?? [], "/home/user")].sort((a, b) => b[0].length - a[0].length);
  const hooksSeen = new Set<string>();
  const words = (opts.redactWords ?? []).filter((w) => w.length >= 3).map((w) => w.toLowerCase()).sort((a, b) => b.length - a.length);
  /** Case-insensitive replacement in ONE pass by plain search: no pattern is built from the words, and a replacement is never searched again. */
  const redact = (text: string): string => {
    if (words.length === 0) return text;
    const lower = text.toLowerCase();
    let out = "";
    let at = 0;
    while (at < text.length) {
      const word = words.find((w) => lower.startsWith(w, at));
      out += word === undefined ? text[at] : "user";
      at += word === undefined ? 1 : word.length;
    }
    return out;
  };

  const cleanString = (s: string): string => {
    let out = s;
    for (const [from, to] of dirForms) out = out.split(from).join(to);
    out = out.replace(UUID_RE, (m) => synthetic(m)).replace(MESSAGE_ID_RE, (m) => (/^msg_\d+$/.test(m) ? m : messageId(m))).replace(USER_PATH_RE, "/home/user").replace(DRIVE_PATH_RE, "/work/other");
    out = redact(out);
    return out.length > MAX_STRING ? `${out.slice(0, MAX_STRING)}...` : out;
  };
  const walk = (v: unknown, key = ""): unknown => {
    // A tool-input delta splits a path across fragments no replacement can match: drop the fragments (the complete assistant line carries the input).
    if (typeof v === "string") return key === "signature" ? "sig" : key === "partial_json" ? "" : cleanString(v);
    if (Array.isArray(v)) return (TRIMMED_LISTS.has(key) || v.length > 8 ? v.slice(0, MAX_LIST) : v).map((x) => walk(x));
    // A streamed fragment can split a path or a name across deltas no replacement can match: the complete assistant line carries the text.
    if (typeof v === "object" && v !== null && ["text_delta", "thinking_delta"].includes((v as { type?: string }).type ?? "")) return { type: (v as { type: string }).type, [(v as { type: string }).type === "text_delta" ? "text" : "thinking"]: "chunk" };
    if (typeof v === "object" && v !== null) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, k)]));
    return v;
  };

  return (line) => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      return null; // a non-JSON line is never recorded
    }
    const head = typeof parsed === "object" && parsed !== null ? (parsed as { type?: unknown; subtype?: unknown }) : {};
    // Hook chatter is noisy and machine-specific: keep the first line of each hook subtype only.
    if (head.type === "system" && typeof head.subtype === "string" && head.subtype.startsWith("hook_")) {
      if (hooksSeen.has(head.subtype)) return null;
      hooksSeen.add(head.subtype);
      // What a hook printed and its name describe the operator's plugins and setup: the line keeps its shape only.
      const obj = { ...(parsed as Record<string, unknown>) };
      for (const k of ["stdout", "stderr", "output"]) if (typeof obj[k] === "string") obj[k] = "";
      if (typeof obj.hook_name === "string") obj.hook_name = "hook";
      parsed = obj;
    }
    // The answer to `initialize` carries the operator's account, folders and model list: it is never recorded (unit 3b, E-17).
    if (head.type === "control_response" && typeof parsed === "object" && parsed !== null) {
      const inner = (parsed as { response?: { response?: unknown } }).response?.response;
      if (typeof inner === "object" && inner !== null && "commands" in inner) return null;
    }
    // The start line lists the operator's tools, skills, plugins and servers by name: a fixture keeps none of them.
    if (head.type === "system" && head.subtype === "init" && typeof parsed === "object" && parsed !== null) {
      const obj = { ...(parsed as Record<string, unknown>) };
      for (const k of TRIMMED_LISTS) if (Array.isArray(obj[k])) obj[k] = [];
      for (const k of ["messaging_socket_path", "powershell_path", "memory_paths", "additional_directories"]) delete obj[k]; // machine paths and pipe names
      parsed = obj;
    }
    if (head.type === "result" && typeof parsed === "object" && parsed !== null) { // the account's credential expiry
      const obj = { ...(parsed as Record<string, unknown>) };
      delete obj.credential_expires_at;
      parsed = obj;
    }
    if (head.type === "rate_limit_event") {
      return JSON.stringify({ type: "rate_limit_event", rate_limit_info: { status: "allowed" } });
    }
    return JSON.stringify(walk(parsed));
  };
}

/** The reasons a fixture text still carries machine data, empty when clean. */
export function machineDataIn(text: string): string[] {
  const found: string[] = [];
  if (/(?<![A-Za-z0-9])[A-Za-z]:[\\/]{1,2}[A-Za-z0-9_.$-]/.test(text)) found.push("drive-letter path");
  if (/\\\\Users\\\\|\/Users\/|\/home\/(?!user\b)/i.test(text)) found.push("user-profile path");
  if ((text.match(MESSAGE_ID_RE) ?? []).some((m) => !/^msg_\d+$/.test(m))) found.push("recorded message id");
  return found;
}
