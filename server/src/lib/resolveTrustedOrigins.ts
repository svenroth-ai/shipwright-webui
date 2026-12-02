/*
 * Trusted-Origin policy for the WS upgrade gate (terminal/routes.ts) +
 * HTTP CORS middleware (index.ts).
 *
 * Background: ADR-072 (HONO_HOST opt-in, iterate v0.8.x) widened the
 * backend bind from `127.0.0.1` to optionally `::` / a literal address,
 * but the Origin gates in both code paths stayed loopback-only. The
 * effect: a user opens the WebUI via Tailscale (`http://<machine>.<tail>.ts.net:5173`),
 * Vite proxies `/api/...` to `localhost:3847`, but Vite forwards the
 * browser's original `Origin` header verbatim → Hono's WS upgrade
 * rejects with `origin_not_allowed`, terminal stays mute. Same shape
 * for direct HTTP calls if the frontend ever moves off loopback.
 *
 * This helper resolves a single coherent policy consumed by both
 * gates, with four modes layered safest-default-first:
 *
 *   1. Explicit allowlist via `WEBUI_TRUSTED_ORIGINS=<comma-separated>` —
 *      narrowest match, takes precedence. Each entry compared as a
 *      string against the incoming Origin (no wildcard / scheme rewrite;
 *      callers must list the exact `http(s)://host[:port]` form they
 *      expect to see).
 *   2. `HONO_HOST` set (any non-empty value) — the user already opted
 *      into a non-loopback bind, accepting any non-empty Origin from
 *      the resulting tailnet/LAN is the consistent posture. Anonymous /
 *      missing Origin is still rejected (curl / scripted callers fall
 *      outside the browser CORS contract).
 *   3. `SHIPWRIGHT_NETWORK_PROFILE` (ADR-081) drives a profile-aware
 *      allowlist (added by ADR-083 — Origin-Gate follow-up to make the
 *      tailscale profile end-to-end functional, terminal + CORS
 *      included):
 *        - `local`     → loopback-only (same shape as default)
 *        - `tailscale` → loopback + resolved Tailscale-IPv4 +
 *                        `*.ts.net` (Tailscale MagicDNS namespace).
 *                        Mirrors Vite's allowedHosts policy so the
 *                        embedded terminal + paste-image + WS replay
 *                        all work via MagicDNS without manual
 *                        `WEBUI_TRUSTED_ORIGINS` config.
 *        - `open`      → any non-empty Origin (same shape as HONO_HOST
 *                        opt-in; explicit operator opt-in to bind on
 *                        every interface).
 *      Only consulted when an `exec` is supplied so unit tests that
 *      don't care about the profile path can still call the function
 *      with no second argument.
 *   4. Default — loopback-only (`localhost` / `127.0.0.1` / `::1`).
 *      Identical to the pre-iterate behaviour; safe in untrusted Wi-Fi.
 *
 * The helper returns an opaque policy object so the caller does not
 * need to know which mode resolved — it just calls `isAllowed(origin)`.
 * `describe()` returns a single-line human summary for the boot log.
 *
 * `isOwnOrigin(origin)` (WU 4A3, operator decision 2026-12-02) is the EXACT
 * subset the operator-route guard uses when a request carries no
 * `Sec-Fetch-Site` (plain http): the WebUI's own origins only, scheme + host
 * + port, derived from the same mode:
 *   - allowlist → exactly the listed entries (they are exact already);
 *   - any       → nothing (an Origin proves nothing there);
 *   - loopback  → `http://{localhost,127.0.0.1,[::1]}:<webui ports>`;
 *   - tailscale → the loopback set, `http://<tailscale-ip>:<webui ports>`,
 *     `http://<magicdns-name>:<webui ports>` and the portless
 *     `https://<magicdns-name>` (`tailscale serve` terminating TLS on :443).
 *     The MagicDNS name is this machine's own (`tailscale status --json
 *     --peers=false`, `Self.DNSName`), read once when the policy is built
 *     (at boot), never the `*.ts.net` wildcard; when it cannot be read only
 *     the IP and loopback forms are own origins and the policy carries a
 *     `warning` line the boot log prints.
 * The WebUI ports are the ports a browser really loads the WebUI from: the
 * server's `PORT` (default 3847) always, and the Vite dev server's
 * `VITE_PORT` (default 5173) ONLY when the caller passes `viteDev: true`
 * (Vite is in front). `server/src/index.ts` sets it from the `--vite-dev`
 * program argument, which only the server's `npm run dev` script passes (the
 * only launch with Vite in front); being an argument, not an env var, it
 * cannot come from `.env.local` or leak into child processes. A production
 * server (`node dist/index.js`, Hono serving client/dist on PORT) runs
 * without it, so a different app on :5173 is not an own origin. An invalid PORT / VITE_PORT falls back to its own
 * default. The Host header is not used: the Vite proxy rewrites it
 * (`changeOrigin: true`).
 */

import { resolveNetworkProfile } from "./resolveNetworkProfile.js";
import type { TailscaleIpExec } from "./resolveTailscaleIp.js";

export type TrustedOriginMode =
  | "loopback"
  | "any"
  | "allowlist"
  | "profile-tailscale";

export interface TrustedOriginPolicy {
  mode: TrustedOriginMode;
  isAllowed: (origin: string | null) => boolean;
  /** Exact match against the WebUI's own origins (see the header); a subset of `isAllowed`. */
  isOwnOrigin: (origin: string) => boolean;
  describe: () => string;
  /** One boot warning line when the own-origin set is narrower than configured (tailscale: MagicDNS name unreadable). */
  warning?: string;
}

// WHATWG URL keeps IPv6 brackets on `.hostname`, so `new URL("http://[::1]")
// .hostname === "[::1]"`. Both forms are listed below — `::1` survives
// purely as a defensive cushion for any caller passing a pre-parsed
// origin string that already stripped the brackets.
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

const LOOPBACK_ORIGIN_HOSTS = ["localhost", "127.0.0.1", "[::1]"];

export interface TrustedOriginOptions {
  /**
   * Vite serves the client on VITE_PORT in front of the server (dev mode). Set by
   * `server/src/index.ts` from the `--vite-dev` program argument of `npm run dev`; default false.
   */
  viteDev?: boolean;
}

function portOrDefault(raw: string | undefined, fallback: string): string {
  const p = raw?.trim();
  if (!p || !/^\d{1,5}$/.test(p)) return fallback;
  const n = Number(p);
  return n >= 1 && n <= 65535 ? String(n) : fallback;
}

/**
 * The ports a browser really loads the WebUI from: the server's PORT always,
 * the Vite dev server's VITE_PORT only in dev mode (`viteDev`, from `--vite-dev`).
 * An invalid entry falls back to its own default instead of being dropped.
 */
export function webuiPorts(env: Record<string, string | undefined>, viteDev = false): string[] {
  const ports = [portOrDefault(env.PORT, "3847")];
  if (viteDev) ports.push(portOrDefault(env.VITE_PORT, "5173"));
  return [...new Set(ports)];
}

/** Exact matcher: the Origin must already be in serialized form (as browsers send it) and in the set. */
function exactOrigins(origins: Iterable<string>): (origin: string) => boolean {
  const set = new Set(origins);
  return (origin) => {
    try {
      const canonical = new URL(origin).origin;
      return canonical === origin && set.has(canonical);
    } catch {
      return false;
    }
  };
}

function httpOrigins(hosts: string[], ports: string[]): string[] {
  return hosts.flatMap((host) => ports.map((port) => `http://${host}:${port}`));
}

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

function isLoopbackOrigin(origin: string): boolean {
  try {
    const u = new URL(origin);
    return LOOPBACK_HOSTS.has(u.hostname);
  } catch {
    return false;
  }
}

function resolveTrustedOriginsRaw(
  env: Record<string, string | undefined>,
  exec?: TailscaleIpExec,
  options: TrustedOriginOptions = {},
): TrustedOriginPolicy {
  const ports = webuiPorts(env, options.viteDev === true);
  // (1) Explicit allowlist — narrowest, takes precedence.
  const rawList = env.WEBUI_TRUSTED_ORIGINS?.trim();
  if (rawList) {
    const entries = rawList
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    const set = new Set(entries);
    return {
      mode: "allowlist",
      isAllowed: (origin) => {
        if (!origin) return false;
        return set.has(origin);
      },
      isOwnOrigin: exactOrigins(entries),
      describe: () =>
        `WEBUI_TRUSTED_ORIGINS allowlist (${entries.length} entr${
          entries.length === 1 ? "y" : "ies"
        }): ${entries.join(", ")}`,
    };
  }

  // (2) HONO_HOST opt-in implies "the bind is non-loopback and I trust
  //     anything reaching it". Accept any non-empty Origin.
  const honoHost = env.HONO_HOST?.trim();
  if (honoHost) {
    return {
      mode: "any",
      isAllowed: (origin) => Boolean(origin && origin.length > 0),
      isOwnOrigin: () => false,
      describe: () =>
        `HONO_HOST=${honoHost} → any non-empty Origin accepted (set WEBUI_TRUSTED_ORIGINS to narrow)`,
    };
  }

  // (3) SHIPWRIGHT_NETWORK_PROFILE — profile-aware allowlist (ADR-083).
  //     Only consulted when an `exec` is supplied; tests without
  //     subprocess access fall through to the default loopback-only.
  if (exec) {
    let profile;
    try {
      profile = resolveNetworkProfile(env, exec);
    } catch {
      // Invalid profile value already throws at boot via resolveHonoHost;
      // here we don't want to crash the policy resolver in addition.
      profile = undefined;
    }
    if (profile) {
      if (profile.profile === "open") {
        return {
          mode: "any",
          isAllowed: (origin) => Boolean(origin && origin.length > 0),
          isOwnOrigin: () => false,
          describe: () =>
            `SHIPWRIGHT_NETWORK_PROFILE=open → any non-empty Origin accepted`,
        };
      }
      if (profile.profile === "tailscale") {
        const tailscaleIp = profile.host;
        const dnsName = resolveTailscaleDnsName(exec);
        const own = [
          ...httpOrigins([...LOOPBACK_ORIGIN_HOSTS, tailscaleIp, ...(dnsName ? [dnsName] : [])], ports),
          ...(dnsName ? [`https://${dnsName}`] : []),
        ];
        return {
          mode: "profile-tailscale",
          isAllowed: (origin) => {
            if (!origin) return false;
            try {
              const u = new URL(origin);
              if (LOOPBACK_HOSTS.has(u.hostname)) return true;
              if (u.hostname === tailscaleIp) return true;
              // Tailscale MagicDNS namespace — any *.ts.net hostname.
              // Reaching the bound port already requires Tailscale-mesh
              // auth so the host-header surface is intra-mesh only;
              // same scoping argument as Vite allowedHosts.
              if (u.hostname.endsWith(".ts.net")) return true;
              return false;
            } catch {
              return false;
            }
          },
          isOwnOrigin: exactOrigins(own),
          describe: () =>
            `SHIPWRIGHT_NETWORK_PROFILE=tailscale → loopback + ${tailscaleIp} + *.ts.net accepted; operator routes without Sec-Fetch-Site: ${own.join(", ")}`,
          ...(dnsName
            ? {}
            : {
                warning:
                  "[network-profile] WARNING: profile=tailscale but this machine's MagicDNS name could not be read " +
                  "(`tailscale status --json --peers=false`); operator routes accept only the Tailscale IP and loopback " +
                  "origins without Sec-Fetch-Site, and the https://<name>.ts.net front is not an own origin until restart",
              }),
        };
      }
      // profile === 'local' → fall through to default loopback (same shape).
    }
  }

  // (4) Safe default — loopback-only.
  return {
    mode: "loopback",
    isAllowed: (origin) => Boolean(origin) && isLoopbackOrigin(origin as string),
    isOwnOrigin: exactOrigins(httpOrigins(LOOPBACK_ORIGIN_HOSTS, ports)),
    describe: () =>
      "loopback-only (localhost / 127.0.0.1 / ::1) — set HONO_HOST, WEBUI_TRUSTED_ORIGINS, or SHIPWRIGHT_NETWORK_PROFILE to widen",
  };
}

/** The literal opaque origin: a sandboxed page (the design viewer), a data: URL or a redirect chain sends `Origin: null`. */
function isNullOrigin(origin: string | null | undefined): boolean {
  return typeof origin === "string" && origin.trim().toLowerCase() === "null";
}

/**
 * The trusted-origin policy of this server. The literal `null` origin is refused in EVERY mode (WU 7, from the 14D
 * review): `any` mode used to accept it, so a sandboxed design page could reach the CORS echo, the terminal WebSocket
 * and the org writes; an allowlist that names `null` does not make it trusted either.
 */
export function resolveTrustedOrigins(
  env: Record<string, string | undefined>,
  exec?: TailscaleIpExec,
  options: TrustedOriginOptions = {},
): TrustedOriginPolicy {
  const policy = resolveTrustedOriginsRaw(env, exec, options);
  return {
    ...policy,
    isAllowed: (origin) => !isNullOrigin(origin) && policy.isAllowed(origin),
    isOwnOrigin: (origin) => !isNullOrigin(origin) && policy.isOwnOrigin(origin),
  };
}
