/** The ports a browser loads the WebUI from (split out of resolveTrustedOrigins.ts). */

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
