import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { getConnInfo } from "@hono/node-server/conninfo";
import type { Context } from "hono";
import { isLoopbackAddress } from "./request-locality.js";

type ReadStatus = (args: string[]) => Promise<string>;
const run = promisify(execFile);
const readStatus: ReadStatus = async (args) => (await run("tailscale", args, {
  timeout: 2000, maxBuffer: 1024 * 1024, windowsHide: true,
})).stdout;

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);
const PROXY_HEADERS = ["forwarded", "via", "x-forwarded-for", "x-forwarded-host", "x-forwarded-proto",
  "x-forwarded-port", "x-forwarded-server", "x-real-ip", "cf-connecting-ip", "true-client-ip"];
const SERVE_HOST = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+\.ts\.net$/;
const SERVE_AUTHORITY = /^([a-z0-9.-]+)(?::([1-9][0-9]{0,4}))?$/;

type NodeStatus = {
  BackendState?: string;
  Self?: { DNSName?: string; UserID?: number; Tags?: string[] };
  User?: Record<string, { LoginName?: string }>;
};
type ServeStatus = {
  TCP?: Record<string, { HTTPS?: boolean }>;
  Web?: Record<string, { Handlers?: Record<string, { Proxy?: string }> }>;
  AllowFunnel?: Record<string, boolean>;
};

async function readOwner(
  authority: string, localBackend: string, load: ReadStatus,
): Promise<string | undefined> {
  const match = SERVE_AUTHORITY.exec(authority);
  if (!match || !SERVE_HOST.test(match[1])) return;
  const [, dns, port = "443"] = match;
  const key = dns + ":" + port;
  const [nodeJson, serveJson] = await Promise.all([
    load(["status", "--json", "--peers=false"]).catch(() => ""),
    load(["serve", "status", "--json"]).catch(() => ""),
  ]);
  const node = JSON.parse(nodeJson) as NodeStatus;
  const serve = JSON.parse(serveJson) as ServeStatus;
  const owner = node.Self?.UserID;
  if (node.BackendState !== "Running" || node.Self?.DNSName?.replace(/\.$/, "").toLowerCase() !== dns ||
      !Number.isSafeInteger(owner) || (node.Self.Tags !== undefined &&
        (!Array.isArray(node.Self.Tags) || node.Self.Tags.length !== 0)) ||
      serve.AllowFunnel?.[key] || serve.TCP?.[port]?.HTTPS !== true ||
      serve.Web?.[key]?.Handlers?.["/"]?.Proxy !== localBackend) return;
  const login = node.User?.[String(owner)]?.LoginName;
  // A simple wire value. Encoded identities are refused rather than interpreted as another login.
  if (typeof login === "string" && /^[!-~]{1,254}$/.test(login) && !/[=,]/.test(login)) return login;
}

function loopbackPeer(c: Context): boolean {
  try {
    return isLoopbackAddress(getConnInfo(c).remote.address);
  } catch {
    return false;
  }
}

/** A caller on the same machine is inside the existing loopback trust boundary.
 * Remote callers must arrive via the actual Serve mapping and its overwritten identity headers.
 */
export function createSetupAccess(
  { host, port, originAllowed }: { host: string; port?: number; originAllowed?: (origin: string) => boolean },
  load: ReadStatus = readStatus,
) {
  let remoteChecks = 0;
  return async (c: Context): Promise<boolean> => {
    if (port === undefined || !LOCAL_HOSTS.has(host) || !loopbackPeer(c) ||
        c.req.header("sec-fetch-site") !== "same-origin") return false;
    const authority = c.req.header("host");
    if (!authority) return false;
    const origin = c.req.header("origin");
    const isRead = c.req.method === "GET" || c.req.method === "HEAD";
    const login = c.req.header("tailscale-user-login");
    const funnel = c.req.header("tailscale-funnel-request");
    if (funnel !== undefined) return false;
    if (login === undefined && !PROXY_HEADERS.some((header) => c.req.header(header) !== undefined)) {
      const local = [...LOCAL_HOSTS].some((name) => authority === name + ":" + port || (port === 80 && authority === name));
      const expected = "http://" + authority.replace(/:80$/, "");
      return local && originAllowed?.(expected) !== false && ((isRead && origin === undefined) || origin === expected);
    }
    if (!login || c.req.header("x-forwarded-proto") !== "https" ||
        c.req.header("x-forwarded-host") !== authority) return false;

    // Fetch Metadata allows an Origin-less GET. Serve preserves Host and sets
    // X-Forwarded-Host from that same input. A write must carry the exact Origin.
    const expectedOrigin = "https://" + authority.replace(/:443$/, "");
    if (!originAllowed?.(expectedOrigin) || (!isRead || origin !== undefined) && origin !== expectedOrigin) return false;
    if (remoteChecks >= 4) return false;
    ++remoteChecks;
    try {
      const backend = host === "::1" ? "[::1]" : host;
      return login === await readOwner(authority, "http://" + backend + ":" + port, load);
    } catch {
      return false;
    } finally {
      --remoteChecks;
    }
  };
}
