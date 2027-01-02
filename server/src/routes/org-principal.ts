import type { Context, Hono, MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { every } from "hono/combine";

import { checkLeadwrightConfigAgreement, leadwrightChildEnv } from "../core/leadwright-cli-env.js";
import { readOperatorSecret, type OperatorSecretDeps } from "../core/leadwright-operator-secret.js";
import { PRINCIPAL_LIMIT, PrincipalError, readPrincipal, writePrincipal, type PrincipalEdit, type OrgDocument } from "../core/org-principal.js";
import { hostAllowlist } from "../external/org/_helpers.js";
import { refuseWithoutFetchMetadata } from "../lib/operator-route-guard.js";
import { orgWriteGuard } from "./org-write-guard.js";

const ROUTE = "/api/org/principal";
interface Deps { leadsRoot: string; honoHost: string; operatorGuard: MiddlewareHandler; leadwrightCheckoutRoot: string | undefined; secretDeps?: OperatorSecretDeps }

function editOf(raw: unknown): PrincipalEdit | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const { revision, before, after } = raw as Record<string, unknown>;
  if (Object.keys(raw).length !== 3 || !(revision === null || typeof revision === "string" && /^[a-f0-9]{64}$/.test(revision)) ||
      typeof before !== "string" || typeof after !== "string") return null;
  return { revision, before, after };
}

function failure(c: Context, error: unknown) {
  const code = error instanceof PrincipalError ? error.code : (error as NodeJS.ErrnoException)?.code;
  switch (code) {
    case "principal_path_unsafe": case "ELOOP": return c.json({ error: "principal_path_unsafe" }, 403);
    case "principal_conflict": return c.json({ error: code }, 412);
    case "principal_busy": return c.json({ error: code }, 409);
    case "principal_invalid": return c.json({ error: code }, 422);
    case "principal_too_large": return c.json({ error: code }, 413);
    default: return c.json({ error: "principal_unavailable" }, 503);
  }
}

export function principalOperatorAccess(deps:Pick<Deps,"leadsRoot"|"leadwrightCheckoutRoot"|"secretDeps">):"leadwright_config_mismatch"|"operator_secret_unavailable"|null {
  const env = leadwrightChildEnv({ leadsRoot: deps.leadsRoot }, deps.secretDeps?.env);
  const agreement = checkLeadwrightConfigAgreement({ checkoutRoot: deps.leadwrightCheckoutRoot ?? deps.leadsRoot, leadsRoot: deps.leadsRoot, childEnv: env });
  if (!agreement.ok) return "leadwright_config_mismatch";
  if (agreement.configPath !== null) env.LEADWRIGHT_DAEMON_CONFIG = agreement.configPath;
  return readOperatorSecret({ ...deps.secretDeps, env }).ok ? null : "operator_secret_unavailable";
}

export function registerOrgPrincipalRoute(app: Hono, deps: Deps) {
  const operator: MiddlewareHandler = async (c, next) => {
    // Safe same-origin GETs omit Origin and take the operator guard's unaudited fast path.
    if (c.req.header("sec-fetch-site") !== "same-origin") {
      return refuseWithoutFetchMetadata(c) ?? c.json({ error: "operator_route_refused" }, 403);
    }
    const refusal=principalOperatorAccess(deps);
    if(refusal)return c.json({error:refusal},refusal==="leadwright_config_mismatch"?409:503);
    c.header("Cache-Control", "no-store");
    return next();
  };
  const guard = every(hostAllowlist(deps.honoHost), deps.operatorGuard, orgWriteGuard, operator);
  for (const [route, document] of [[ROUTE, "profile"], ["/api/org/sharedprofile", "profile"], ["/api/org/conventions", "conventions"]] as const satisfies readonly [string, OrgDocument][]) {
  app.get(route, guard, async (c) => {
    try { return c.json(await readPrincipal(deps.leadsRoot, document)); }
    catch (error) { return failure(c, error); }
  });
  app.post(route, guard, bodyLimit({ maxSize: 6 * PRINCIPAL_LIMIT + 1024,
    onError: (c) => c.json({ error: "principal_too_large" }, 413) }), async (c) => {
    const edit = editOf(await c.req.json().catch(() => null));
    if (!edit) return c.json({ error: "principal_invalid" }, 400);
    try { return c.json(await writePrincipal(deps.leadsRoot, edit, document)); }
    catch (error) { return failure(c, error); }
  });
  }
}
