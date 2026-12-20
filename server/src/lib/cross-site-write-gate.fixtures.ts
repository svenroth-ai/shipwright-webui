import { vi } from "vitest";
import { resolveTrustedOrigins, type TrustedOriginPolicy } from "./resolveTrustedOrigins.js";

const tailscaleExec = () => vi.fn(() => "100.64.0.1\n");

export interface ModeCase {
  mode: string;
  make: (viteDev: boolean) => TrustedOriginPolicy;
  /** A page of the WebUI itself (an own origin; null under any, where nothing is "own"). */
  own: string | null;
  /** Trusted by the policy but not the WebUI's page (null when the mode has none). */
  trustedNotOwn: string | null;
}

export const MODES: ModeCase[] = [
  { mode: "loopback", make: (v) => resolveTrustedOrigins({}, undefined, { viteDev: v }), own: "http://localhost:3847", trustedNotOwn: "http://localhost:9999" },
  { mode: "allowlist", make: (v) => resolveTrustedOrigins({ WEBUI_TRUSTED_ORIGINS: "https://ui.example:8443" }, undefined, { viteDev: v }), own: "https://ui.example:8443", trustedNotOwn: null },
  { mode: "profile-tailscale", make: (v) => resolveTrustedOrigins({ SHIPWRIGHT_NETWORK_PROFILE: "tailscale" }, tailscaleExec(), { viteDev: v }), own: "http://100.64.0.1:3847", trustedNotOwn: "https://other.tail1234.ts.net" },
  { mode: "any", make: (v) => resolveTrustedOrigins({ HONO_HOST: "0.0.0.0" }, undefined, { viteDev: v }), own: null, trustedNotOwn: "http://anything.example:5173" },
];
export const UNTRUSTED = "http://evil.example";

