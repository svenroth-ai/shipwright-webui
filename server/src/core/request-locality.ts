/*
 * request-locality.ts: is this HTTP request local or remote?
 *
 * FR-01.19 (folder tree): files that .gitignore excludes (a `.env`, key files)
 * are not listed to a REMOTE caller unless it asks for them explicitly.
 * Until iterate-2026-12-17-upload-and-listing the server had NO per-request
 * notion of "remote": the origin policy (resolveTrustedOrigins) decides which
 * browser origins may call, and the bind host decides which interfaces listen,
 * but nothing looked at the peer. This is that one classifier.
 *
 * Local = a direct connection whose socket peer is loopback or one of THIS
 * machine's own interface addresses (the `tailscale` profile binds the
 * tailnet IP, so the owner's own browser arrives from it), and that carries
 * no proxy evidence. Everything else is remote:
 *   - the peer is unknown (no Node connection info): fail closed;
 *   - an address-bearing proxy header (Forwarded, X-Forwarded-For, X-Real-IP)
 *     names any hop that is not loopback/own, or cannot be parsed (a local
 *     browser behind the Vite dev proxy, which sets X-Forwarded-For to its
 *     own peer, stays local);
 *   - any other proxy marker is present (Via, X-Forwarded-Host/Proto/Port/Server,
 *     CF-Connecting-IP, True-Client-IP, Tailscale-User-Login).
 * A loopback reverse proxy that adds NO header cannot be told apart from a
 * local caller: it must set one, or the app must not be bound behind it.
 *
 * NOT an authorisation gate: do not reuse it to decide who MAY read or write.
 * It is not an authentication: a caller on this machine can omit the headers,
 * and any caller can pass the explicit opt-in. It sets a safe DEFAULT for what
 * the listing shows.
 */

import { networkInterfaces } from "node:os";
import type { Context } from "hono";
import { getConnInfo } from "@hono/node-server/conninfo";

const ADDRESS_HEADERS = ["x-forwarded-for", "x-real-ip"] as const;
const MARKER_HEADERS = [
  "via",
  "x-forwarded-host",
  "x-forwarded-proto",
  "x-forwarded-port",
  "x-forwarded-server",
  "cf-connecting-ip",
  "true-client-ip",
  "tailscale-user-login",
] as const;

function normalize(address: string): string {
  let a = address.trim().replace(/^\[|\]$/g, "");
  if (a.toLowerCase().startsWith("::ffff:")) a = a.slice(7);
  return a.toLowerCase();
}

/** True for 127.0.0.0/8, ::1 and the IPv4-mapped forms of both. */
export function isLoopbackAddress(address: string | undefined): boolean {
  if (!address) return false;
  const a = normalize(address);
  return a === "::1" || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(a);
}

/** Addresses of this machine's own interfaces; replaceable in tests. */
let ownAddresses: () => Set<string> = () => {
  const out = new Set<string>();
  for (const list of Object.values(networkInterfaces())) {
    for (const i of list ?? []) out.add(normalize(i.address.split("%")[0]));
  }
  return out;
};
export function __setOwnAddressesForTests(fn: (() => Set<string>) | null): void {
  ownAddresses = fn ?? (() => new Set<string>());
}

function isLocalAddress(address: string | undefined): boolean {
  if (!address) return false;
  return isLoopbackAddress(address) || ownAddresses().has(normalize(address.split("%")[0]));
}

function peerAddress(c: Context): string | undefined {
  try {
    return getConnInfo(c).remote.address;
  } catch {
    return undefined; // no Node connection info (for example a bare app.request in a test)
  }
}

/** Hops named by Forwarded `for=` parameters, or null when the header cannot be parsed. */
function forwardedHops(value: string): string[] | null {
  const hops: string[] = [];
  for (const element of value.split(",")) {
    const m = /(?:^|;)\s*for\s*=\s*("?)([^";]+)\1/i.exec(element);
    if (!m) return null;
    hops.push(m[2].replace(/:\d+$/, ""));
  }
  return hops;
}

export function isRemoteRequest(c: Context): boolean {
  if (!isLocalAddress(peerAddress(c))) return true;
  for (const h of ADDRESS_HEADERS) {
    const v = c.req.header(h);
    if (v === undefined) continue;
    const hops = v.split(",").map((x) => x.trim());
    if (hops.some((x) => !isLocalAddress(x))) return true;
  }
  const fwd = c.req.header("forwarded");
  if (fwd !== undefined) {
    const hops = forwardedHops(fwd);
    if (hops === null || hops.some((x) => !isLocalAddress(x))) return true;
  }
  return MARKER_HEADERS.some((h) => c.req.header(h) !== undefined);
}
