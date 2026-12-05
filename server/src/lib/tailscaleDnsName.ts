/** This machine's MagicDNS name (split out of resolveTrustedOrigins.ts). */
import type { TailscaleIpExec } from "./resolveTailscaleIp.js";

// `--peers=false` keeps the output to this node (a large tailnet's peer list
// could otherwise outgrow execSync's buffer); maxBuffer is a second cushion.
const TAILSCALE_STATUS_CMD = "tailscale status --json --peers=false";
const DNS_NAME_RE = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/;

/** This machine's MagicDNS name (`Self.DNSName` without the trailing dot), or null when it cannot be read. */
export function resolveTailscaleDnsName(exec: TailscaleIpExec): string | null {
  try {
    const status = JSON.parse(
      String(exec(TAILSCALE_STATUS_CMD, { encoding: "utf8", timeout: 2000, maxBuffer: 4 * 1024 * 1024 })),
    ) as { Self?: { DNSName?: unknown } };
    const raw = status.Self?.DNSName;
    if (typeof raw !== "string") return null;
    const name = raw.trim().replace(/\.$/, "").toLowerCase();
    return DNS_NAME_RE.test(name) && name.endsWith(".ts.net") ? name : null;
  } catch {
    return null;
  }
}
