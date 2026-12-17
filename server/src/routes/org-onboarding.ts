import type { Hono, MiddlewareHandler } from "hono";
import { isAbsoluteFolder } from "./org-assistant-edit.js";
import type { AssistantWizardRouteDeps } from "./org-assistant-wizard.js";
import type { LeadwrightCliOutcome, runLeadwrightCli, runLeadwrightOperatorCli } from "../core/leadwright-cli-client.js";

const BASE = "/api/org/assistants";
const LOOPBACK = new Set(["127.0.0.1", "::1", "[::1]", "localhost"]);
const ID = /^(?!you$)[a-z0-9][a-z0-9-]*$/;
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const SETUP_STATUS_TIMEOUT_MS = 45_000;
// First setup checks the host twice and applies owner-only permissions to
// the credential directory and files. On Windows each ACL check is a process.
const SETUP_INIT_TIMEOUT_MS = 120_000;
const text = (value: unknown): value is string => typeof value === "string" && value.length <= 2048;
const strings = (value: unknown, limit = 128): value is string[] => Array.isArray(value) && value.length <= limit && value.every(text);
const object = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;

const localFolder = (value: unknown): value is string => isAbsoluteFolder(value) && /^(?:[A-Za-z]:[\\/]|\/(?![\\/]))/.test(value);

function projectFolders(input: Record<string, unknown>, registered: readonly { id: string; path: string }[]): string[] | null {
  const known = new Map(registered.map(({ id, path }) => [id, path]));
  const { projectIds, projectFolders: folders = [] } = input;
  if (!strings(projectIds, 32) || !strings(folders, 32) || projectIds.some((id) => !known.has(id)) ||
      !folders.every(localFolder)) return null;
  const paths = [...new Set([...projectIds.map((id) => known.get(id)!), ...folders])];
  return paths.length <= 32 ? paths : null;
}

function setupView(outcome: LeadwrightCliOutcome) {
  if (outcome.kind === "ok") {
    const { setup, findings, observerSkill } = outcome.reply;
    if ((setup === "ready" || setup === "missing" || setup === "blocked") && strings(findings, 32)) {
      return { setup, findings: findings.filter((item) => /^[a-z0-9:-]{1,100}$/.test(item)),
        ...(text(observerSkill) ? { observerSkill } : {}) };
    }
  }
  return { setup: "blocked", findings: [outcome.kind === "not_configured" ? "install-missing" :
    outcome.kind === "transport_failed" ? "setup-call-failed" : "setup-unavailable"] };
}

function sourceCatalog(outcome: LeadwrightCliOutcome) {
  if (outcome.kind !== "ok") return null;
  const { projects, protectedProjects, codex, claude, incomplete } = outcome.reply;
  if (!strings(projects) || typeof incomplete !== "boolean" || !Array.isArray(codex) || !Array.isArray(claude) ||
      codex.length > 128 || claude.length > 128) return null;
  type Session = { project: string; at: string } & ({ sessionId: string } | { threadId: string; rollout: string });
  const rows = (raw: unknown[], source: "claude" | "codex") => raw.flatMap<Session>((value) => {
    const session = object(value);
    const id = session?.[source === "claude" ? "sessionId" : "threadId"];
    if (!session || typeof id !== "string" || !UUID.test(id) || !text(session.project) || !projects.includes(session.project) || !text(session.at)) return [];
    const meta = { project: session.project, at: session.at };
    return source === "claude" ? [{ sessionId: id, ...meta }] :
      text(session.rollout) ? [{ threadId: id, rollout: session.rollout, ...meta }] : [];
  });
  return { projects, ...(strings(protectedProjects) ? { protectedProjects: protectedProjects.filter((p) => projects.includes(p)) } : {}), claude: rows(claude, "claude"), codex: rows(codex, "codex"), incomplete };
}

export function mountOrgOnboarding(app: Hono, deps: AssistantWizardRouteDeps, cap: MiddlewareHandler, read: typeof runLeadwrightCli, write: typeof runLeadwrightOperatorCli) {
  const root = { leadsRoot: deps.leadsRoot };
  const configured = { ...root, sdkSessionsPath: deps.sdkSessionsPath };
  const checkout = deps.leadwrightCheckoutRoot;
  const projects = () => deps.setupProjects?.() ?? [];
  const browserIntent: MiddlewareHandler = async (c, next) => c.req.header("x-shipwright-client") === "wizard"
    ? next() : c.json({ error: "client_header_required" }, 403);
  app.get(BASE + "/onboarding", async (c) => {
    const loopback = LOOPBACK.has(deps.honoHost) && deps.setupPort !== undefined;
    return c.json({ ...setupView(await read(checkout, ["setup", "status"], { ...root, timeoutMs: SETUP_STATUS_TIMEOUT_MS })), canSetup: loopback,
      projects: loopback ? projects().map(({ id, name }) => ({ id, name })) : [] });
  });
  const localSetup: MiddlewareHandler = async (c, next) => {
    const port = deps.setupPort;
    const origin = c.req.header("origin");
    let own = false;
    if (origin && port !== undefined && LOOPBACK.has(deps.honoHost)) {
      try {
        const url = new URL(origin);
        own = LOOPBACK.has(url.hostname) && (url.port === "" ? url.protocol === "https:" ? 443 : 80 : Number(url.port)) === port;
      } catch { /* Malformed origin. */ }
    }
    if (!own || c.req.header("sec-fetch-site") !== "same-origin") return c.json({ error: "local_setup_required" }, 403);
    await next();
  };
  app.post(BASE + "/onboarding", cap, deps.operatorGuard, browserIntent, localSetup, async (c) => {
    const input = object(await c.req.json().catch(() => null));
    const readableProjects = input === null ? null : projectFolders(input, projects());
    if (!input || readableProjects === null || !strings(input.skillRoots, 32) || !strings(input.syncRoots, 32) ||
        Object.hasOwn(input, "syncFolderApprovals") || (input.localOnly !== undefined && input.localOnly !== true) ||
        (input.syncRoots.length === 0) !== (input.localOnly === true)) return c.json({ error: "invalid_setup" }, 400);
    const setup = await read(checkout, ["setup", "init"], { ...root, timeoutMs: SETUP_INIT_TIMEOUT_MS, input: { setup: {
      port: deps.setupPort, ipv6: deps.honoHost === "::1" || deps.honoHost === "[::1]", sdkSessionsPath: deps.sdkSessionsPath,
      skillRoots: input.skillRoots, syncRoots: input.syncRoots, ...(input.localOnly === true ? { localOnly: true } : {}),
      readableProjects,
    } } });
    return c.json(setupView(setup));
  });
  app.post(BASE + "/onboarding/extend", cap, deps.operatorGuard, browserIntent, localSetup, async (c) => {
    const input = object(await c.req.json().catch(() => null));
    const readableProjects = input === null ? null : projectFolders(input, projects());
    if (!input || Object.keys(input).some((key) => !["projectIds", "projectFolders", "skillRoots"].includes(key)) ||
        readableProjects === null || !strings(input.skillRoots, 32) ||
        !input.skillRoots.every(localFolder) ||
        input.skillRoots.length + readableProjects.length === 0) return c.json({ error: "invalid_setup" }, 400);
    const setup = setupView(await read(checkout, ["setup", "extend"], {
      ...root, timeoutMs: SETUP_INIT_TIMEOUT_MS, input: { setup: { skillRoots: [...new Set(input.skillRoots)], readableProjects } },
    }));
    const { setup: state, findings } = setup;
    return c.json(state === "missing" ? { setup: "blocked", findings: ["daemon-config"] } : { setup: state, findings });
  });
  app.post(BASE + "/read-folder-check", cap, deps.operatorGuard, browserIntent, async (c) => {
    const input = object(await c.req.json().catch(() => null));
    const folder = input?.folder;
    if (!text(folder) || !folder || folder.length > 1024) return c.json({ error: "invalid_folder" }, 400);
    const checked = await write(checkout, ["observation", "sources", "--folder", folder], {
      ...configured, requiredCommandUsage: "observation sources --stdin", timeoutMs: 15_000,
    });
    const access = checked.kind === "ok" ? checked.reply.folderAccess : undefined;
    return c.json({ access: access === "local" || access === "protected" || access === "blocked" ? access : "unknown" });
  });
  app.get(BASE + "/observation-sources", deps.operatorGuard, async (c) => {
    const session = c.req.query("session");
    const assistant = c.req.query("assistant");
    if (assistant !== undefined && !ID.test(assistant)) return c.json({ error: "invalid_assistant_id" }, 400);
    if (session !== undefined && !UUID.test(session)) return c.json({ error: "invalid_session_id" }, 400);
    const catalog = sourceCatalog(await write(checkout, ["observation", "sources", ...(session ? [session] : []), ...(assistant ? ["--assistant", assistant] : [])], {
      ...configured, requiredCommandUsage: "observation sources --stdin", timeoutMs: 30_000,
    }));
    return catalog === null ? c.json({ error: "observation_sources_unavailable" }, 503) : c.json(catalog);
  });
  app.get(BASE + "/:id/observation-scope", deps.operatorGuard, async (c) => {
    const id = c.req.param("id");
    if (id === undefined || !ID.test(id)) return c.json({ error: "invalid_assistant_id" }, 400);
    const outcome = await read(checkout, ["state", "get", id], configured);
    if (outcome.kind !== "ok" || outcome.reply.id !== id) return c.json({ error: "observation_scope_unavailable" }, 503);
    const assistant = object(outcome.reply.assistant);
    if (assistant === null || !Number.isSafeInteger(assistant.rev)) return c.json({ error: "observation_scope_unavailable" }, 503);
    return c.json({ rev: assistant.rev, sources: assistant.observationSources ?? null, editable: assistant.status !== "archived" });
  });
  app.post(BASE + "/:id/observation-scope", cap, deps.operatorGuard, browserIntent, async (c) => {
    const id = c.req.param("id");
    const input = object(await c.req.json().catch(() => null));
    if (id === undefined || !ID.test(id) || typeof input?.rev !== "number" || !Number.isSafeInteger(input.rev) || input.rev < 1 || !object(input.sources)) {
      return c.json({ error: "invalid_observation_scope" }, 400);
    }
    const outcome = await write(checkout, ["state", "update", id, "--if-match", String(input.rev), "--group", "observation"],
      { ...configured, input: { change: { observationSources: input.sources } } });
    if (outcome.kind === "ok" && outcome.reply.id === id) return c.json({ saved: true });
    if (outcome.kind === "refused" && (outcome.exit === "conflict" || outcome.exit === "validation")) return c.json({ error: "observation_scope_refused" }, 409);
    return c.json({ error: "observation_scope_unconfirmed", outcomeUnknown: true }, 502);
  });
}
