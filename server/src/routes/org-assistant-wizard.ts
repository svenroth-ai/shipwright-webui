import { setupSuggestions } from "../core/setup-suggestions.js";
import { sharedSkillRefs } from "../core/shared-skill-view.js";
/*
 * routes/org-assistant-wizard.ts — the new-assistant wizard's routes
 * (assistant-sessions WU 9A, AS-13). Every Leadwright call goes through WU
 * B2's one client (`core/leadwright-cli-client.ts`); nothing here writes a
 * Leadwright file. Views: `types/org-assistant-wizard.ts`.
 *
 *   GET  /api/org/assistants/create-availability
 *     present / broken from WU B1's reader; for an ABSENT leadwright.json,
 *     `leadwright contract` decides between `cli_ready` (contract version 1:
 *     the first `state create` makes the file) and `absent`. Broken is never
 *     absent.
 *   GET  /api/org/assistants/wake-options[?for=<id>]
 *     `wake options --new` (read); with `for`, `wake options <id>`: the picker
 *     of an existing assistant's wake Edit, without its own output (WU 9B)
 *   GET  /api/org/assistants/skill-check?target= `skill check <id|folder>` (read,
 *     synchronous, no task; the target is an assistant id or an absolute folder).
 *     Leadwright itself confines a folder target to the daemon config's
 *     skillRoots (contract: "a skill folder given by absolute path inside
 *     skillRoots"; outside is denied, reason skill-outside-roots), so a caller
 *     cannot make it run the tests of an arbitrary folder. A readable result
 *     is recorded in the skill-check ledger (`core/skill-check-ledger.ts`):
 *     the assistant page's skill Edit sets only a skill checked here (WU 9B).
 *   POST /api/org/assistants/skill-check-task    `skill check-task create <skill> [--control on]`
 *     (operator: the intent/upgrade step as a board task; body `{ skill,
 *     control? }`, where `skill` is a skill name or an assistant id; `control:
 *     true` is the control hint's Fix on the assistant page, WU 9B)
 *   GET  /api/org/assistants/skill-check-task/:taskId `skill check-task result` (read)
 *   POST /api/org/assistants                     `state create <id> --stdin` (operator)
 *
 * The two operator calls run behind the operator-route guard (brief 5c) and
 * pass the operator secret on stdin only (`runLeadwrightOperatorCli`). A
 * leadwright.json that exists but cannot be used refuses every route with
 * the reader's own failure (broken is not absent).
 *
 * Every GET here starts a Leadwright process, so a GET a browser marks as
 * cross-site or same-site (an <img> on another page), or one without the
 * wizard client's own `x-shipwright-client: wizard` header, is refused
 * before anything runs; `skill check` (it runs the skill's own tests) also runs at
 * most once per target at a time and at most two targets at once (429
 * `busy` beyond that). POST bodies are capped at 64 KB before they are
 * parsed.
 *
 * Refusals reach the browser as a status and an error code (plus
 * Leadwright's `error.reason` slug); Leadwright's free-text message stays in
 * the server log, except on a validation refusal of the operator's own
 * record (422), where it says which field to fix. A write whose reply
 * Leadwright gave but this server could not read is 502 with
 * `outcomeUnknown: true`: the assistant or task may exist.
 */
import path from "node:path";

import { Hono, type Context, type MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";

import {
  checkLeadwrightCliContract,
  leadwrightCliHttp,
  runLeadwrightCli,
  runLeadwrightOperatorCli,
  type LeadwrightCliOutcome,
} from "../core/leadwright-cli-client.js";
import { readLeadwrightState, type LeadwrightStateResult } from "../core/leadwright-state-reader.js";
import type { SkillCheckLedger } from "../core/skill-check-ledger.js";
import { learningFocus } from "../core/learning-focus.js";
import { isAllowedOrgRouteHost } from "../external/org/_helpers.js";
import { stateFailureResponse } from "../external/org/assistants-view.js";
import {
  assistantCreatedView,
  checkTaskCreatedView,
  checkTaskResultView,
  skillCheckView,
  wakeOptionsView,
} from "../external/org/assistant-wizard-views.js";
import type { CreateAvailabilityView } from "../types/org-assistant-wizard.js";
import { orgWriteGuard } from "./org-write-guard.js";
import { projected, REASON_SLUG } from "./org-assistant-wizard-reply.js";
import { daemonView, mountDaemonControl } from "./org-daemon-control.js";
import { knownModels } from "../chat/chat-known-models.js";
import { mountCommunication } from "./org-communication.js";
import { mountOrgOnboarding } from "./org-onboarding.js";

export { REASON_SLUG };

export const ASSISTANT_ID_RE = /^(?!you$)[a-z0-9][a-z0-9-]*$/;
/** Leadwright's SKILL_NAME_RE (lib/leadwright-state-schema.ts). */
export const SKILL_NAME_RE = /^[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9_-])?(\/[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9_-])?)*$/;
const TASK_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// oxlint-disable-next-line no-control-regex -- control characters are what is refused
export const CONTROL_RE = /[\u0000-\u001f\u007f-\u009f]/;
/** The record fields the wizard sets; anything else is refused before the CLI runs. */
export const WIZARD_RECORD_KEYS = new Set([
  "name", "skill", "reports_to", "stage", "wake", "output", "approver", "readRoots", "writeRoots", "budget",
  "learnings_path", "max_concurrent_tasks", "model", "status", "observationSources", "protectedReadRoots", "watcherFocus", "learningFocus", "sharedSkills", "setupSuggestions",
]);
const MAX_RECORD_CHARS = 32 * 1024;
/** `skill check` runs the skill's own tests in `control.py check` (Leadwright allows it 120 s). */
export const SKILL_CHECK_TIMEOUT_MS = 150_000;
/**
 * How many skill checks may be alive at once. A slot is held until the check's CLI process is really gone (its
 * `close`), not until the answer settled: a check ended at the deadline frees nothing while its process still runs
 * (WU 14C, from the WU 9B doubt review). Descendants that outlive the CLI on Windows are a Known gap
 * (`core/leadwright-process.ts`).
 */
export const MAX_CONCURRENT_SKILL_CHECKS = 2;
/** A slot whose process never reports its end is let go after this long, so one stuck child cannot block checks for good. */
export const SKILL_CHECK_SLOT_HOLD_CAP_MS = 5 * 60_000;
const MAX_BODY_BYTES = 64 * 1024;

export interface AssistantWizardRouteDeps {
  honoHost: string;
  leadsRoot: string;
  leadwrightCheckoutRoot: string | undefined;
  /** The WebUI's task list: `check-task create` writes the task into it. */
  sdkSessionsPath: string;
  /** The operator-route guard (lib/operator-route-guard.ts) on the same policy as CORS. */
  operatorGuard: MiddlewareHandler;
  setupPort?: number;
  setupAccess?: (c: Context) => Promise<boolean>;
  setupProjects?: () => readonly { id: string; name: string; path: string }[];
  folderTrustDeps?: import("../external/assistant-start/folder-trust.js").FolderTrustDeps;
  readState?: (leadsRoot: string) => LeadwrightStateResult;
  runCli?: typeof runLeadwrightCli;
  runOperatorCli?: typeof runLeadwrightOperatorCli;
  checkContract?: typeof checkLeadwrightCliContract;
  /** Records every skill a check reported (WU 9B); shared with the skill Edit route. */
  skillCheckLedger?: SkillCheckLedger;
}

/** The header the wizard client sends on every call (client/src/lib/assistantWizardApi.ts). */
export const WIZARD_CLIENT_HEADER = "x-shipwright-client";
const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
/**
 * Every read here (GET, and HEAD, which Hono answers with the GET handler)
 * spawns a Leadwright process. A read a browser marks `cross-site` or
 * `same-site` (an <img>, a link prefetch) is refused, and so is any read
 * without the wizard client's header, whoever the caller; both before
 * anything runs. Writes are the operator-route guard's job.
 */
const sameSiteReadsOnly: MiddlewareHandler = async (c, next) => {
  if (!WRITE_METHODS.has(c.req.method)) {
    const site = c.req.header("sec-fetch-site");
    if (site === "cross-site" || site === "same-site") return c.json({ error: "cross_site_read_refused" }, 403);
    // A browser sends no Sec-Fetch-Site to a plain-http origin (a Tailscale address): a custom header,
    // which an <img> or a link cannot set and a cross-origin fetch cannot set without a preflight
    // CORS refuses, is what keeps another page from starting a Leadwright process there.
    if (c.req.header(WIZARD_CLIENT_HEADER) !== "wizard") return c.json({ error: "client_header_required" }, 403);
  }
  await next();
};

/**
 * An assistant id, or an absolute DRIVE or POSIX folder path (never something the CLI could read as an option). A
 * UNC share (`\\host\share`) or a device path (`\\?\`, `\\.\`) is refused (WU 14C, from the WU 9B doubt review):
 * the folder's containment in Leadwright's skillRoots is checked there, and a path that is stat-ed before it is
 * refused would make this machine open an outbound SMB connection to a host the operator never named.
 */
export function isSkillCheckTarget(target: string): boolean {
  if (target === "" || target.length > 1000 || target.startsWith("-") || CONTROL_RE.test(target)) return false;
  // A UNC share (`//host/x`), a device or NT-namespace path (`\\\\?\\`, `\\??\\UNC\\...`) or a root-relative backslash path: never a skill folder.
  if (/^[\\/]{2}/.test(target) || target.startsWith("\\")) return false;
  return ASSISTANT_ID_RE.test(target) || path.win32.isAbsolute(target) || path.posix.isAbsolute(target);
}

export function createAssistantWizardRouter(deps: AssistantWizardRouteDeps): Hono {
  const app = new Hono();
  const readState = deps.readState ?? ((root: string) => readLeadwrightState(root));
  const runCli = deps.runCli ?? runLeadwrightCli;
  const runOperatorCli = deps.runOperatorCli ?? runLeadwrightOperatorCli;
  const checkContract = deps.checkContract ?? checkLeadwrightCliContract;
  const cliOptions = { leadsRoot: deps.leadsRoot };
  const operatorOptions = { leadsRoot: deps.leadsRoot, sdkSessionsPath: deps.sdkSessionsPath };

  app.use("/api/org/assistants/*", async (c, next) => {
    if (!isAllowedOrgRouteHost(deps.honoHost)) return c.json({ error: "host_not_allowed" }, 403);
    await next();
  });
  app.use("/api/org/assistants", async (c, next) => {
    if (!isAllowedOrgRouteHost(deps.honoHost)) return c.json({ error: "host_not_allowed" }, 403);
    await next();
  });
  // Deliberately repeated from the parent `/api/org/*` router, so this router is safe on its own (and in its tests).
  app.use("/api/org/assistants/*", orgWriteGuard, sameSiteReadsOnly);
  app.use("/api/org/assistants", orgWriteGuard, sameSiteReadsOnly);
  const capBody = bodyLimit({ maxSize: MAX_BODY_BYTES, onError: (c) => c.json({ error: "body_too_large" }, 413) });
  mountDaemonControl(app, { checkout: deps.leadwrightCheckoutRoot, ...operatorOptions, guard: deps.operatorGuard, read: runCli, write: runOperatorCli }, capBody);
  mountOrgOnboarding(app, deps, capBody, runCli, runOperatorCli);
  mountCommunication(app, deps, capBody, runOperatorCli);
  const skillChecks = new Map<string, Promise<LeadwrightCliOutcome>>();
  let liveSkillChecks = 0;

  /** null when the routes may run (present or absent); else the broken file's own answer. */
  const brokenState = (c: Context): Response | null => {
    const read = readState(deps.leadsRoot);
    if (read.ok || read.reason === "absent") return null;
    const failed = stateFailureResponse(read);
    return c.json(failed.body, failed.status);
  };

  app.get("/api/org/assistants/create-availability", async (c) => {
    const read = readState(deps.leadsRoot);
    const answer = (view: CreateAvailabilityView) => c.json(view, 200);
    if (read.ok) return answer({ availability: "present", reason: null });
    if (read.reason !== "absent") return answer({ availability: "broken", reason: stateFailureResponse(read).body.error });
    const outcome = await checkContract(deps.leadwrightCheckoutRoot, cliOptions);
    if (outcome.kind === "ok") return answer({ availability: "cli_ready", reason: null });
    const reason = String(leadwrightCliHttp(outcome).body.error);
    if (outcome.kind !== "not_configured") console.warn(`[assistant-wizard] leadwright contract check: ${reason}`);
    return answer({ availability: "absent", reason });
  });

  app.get("/api/org/assistants/model-catalogue", async (c) => {
    const outcome = await checkContract(deps.leadwrightCheckoutRoot, cliOptions);
    if (outcome.kind !== "ok") return projected(c, "model catalogue", outcome, () => null);
    const raw = outcome.reply;
    if (raw.assistantModelsVersion !== 1 || !Array.isArray(raw.pricedModels) ||
        !raw.pricedModels.every((id) => typeof id === "string" && /^claude-(?:sonnet|opus|haiku)-[0-9]{1,2}-[0-9]{1,2}$/.test(id) && id.length <= 100)) {
      return c.json({ error: "assistant_models_unavailable" }, 503);
    }
    const pricedModels = [...new Set(raw.pricedModels)] as string[];
    const discovered = knownModels().map((entry) => entry.model).filter((id) =>
      /^claude-(?:sonnet|opus|haiku)-[0-9]{1,2}-[0-9]{1,2}$/.test(id) && id.length <= 100);
    return c.json({ pricedModels, models: [...new Set([...pricedModels, ...discovered])] });
  });

  app.get("/api/org/assistants/model-options", deps.operatorGuard, async (c) => {
    const assistantId = c.req.query("for") ?? "--new";
    if (assistantId !== "--new" && !ASSISTANT_ID_RE.test(assistantId)) return c.json({ error: "invalid_assistant_id" }, 400);
    const models = Object.fromEntries(knownModels().filter(({value, model}) =>
      ["sonnet", "opus", "haiku"].includes(value) && /^claude-[a-z0-9-]+$/.test(model))
      .map(({value, model}) => [value, model]));
    const outcome = await runOperatorCli(deps.leadwrightCheckoutRoot, ["assistant", "chat"], {
      ...operatorOptions, requiredCommandUsage: "assistant chat --stdin",
      input: { chat: { action: "modelOptions", assistantId, ...(Object.keys(models).length ? { catalogue: models } : {}) } },
    });
    return projected(c, "assistant chat", outcome, (reply) => {
      const view = reply.chat as Record<string, unknown> | undefined;
      const valid = (value: unknown) => value === null || typeof value === "string" && /^[a-z0-9-]{1,100}$/.test(value);
      if (!view || typeof view.legacy !== "boolean" || !valid(view.assistantModel) ||
          !valid(view.learningModel) || !valid(view.assessmentModel)) return null;
      return { legacy: view.legacy, assistantModel: view.assistantModel, learningModel: view.learningModel, assessmentModel: view.assessmentModel };
    });
  });

  app.get("/api/org/assistants/wake-options", async (c) => {
    const forId = c.req.query("for");
    if (forId !== undefined && !ASSISTANT_ID_RE.test(forId)) return c.json({ error: "invalid_assistant_id" }, 400);
    const broken = brokenState(c);
    if (broken) return broken;
    const outcome = await runCli(deps.leadwrightCheckoutRoot, ["wake", "options", forId ?? "--new"], cliOptions);
    return projected(c, "wake options", outcome, (r) => {
      // An existing assistant's picker must be the one Leadwright answered for that assistant.
      if (forId !== undefined && r.id !== forId) return null;
      const options = wakeOptionsView(r);
      return options === null ? null : { options };
    });
  });

  app.get("/api/org/assistants/skill-check", async (c) => {
    const target = c.req.query("target") ?? "";
    if (!isSkillCheckTarget(target)) return c.json({ error: "invalid_target" }, 400);
    const broken = brokenState(c);
    if (broken) return broken;
    let running = skillChecks.get(target);
    if (!running) {
      if (skillChecks.size >= MAX_CONCURRENT_SKILL_CHECKS || liveSkillChecks >= MAX_CONCURRENT_SKILL_CHECKS) return c.json({ error: "busy" }, 429);
      liveSkillChecks++;
      let released = false;
      const release = (): void => {
        if (released) return;
        released = true;
        clearTimeout(holdCap);
        liveSkillChecks--;
      };
      const holdCap = setTimeout(release, SKILL_CHECK_SLOT_HOLD_CAP_MS);
      holdCap.unref?.();
      running = runCli(deps.leadwrightCheckoutRoot, ["skill", "check", target], { ...cliOptions, timeoutMs: SKILL_CHECK_TIMEOUT_MS, onClosed: release });
      skillChecks.set(target, running);
      void running
        .then((outcome) => {
          // A killed child (deadline or output cap) is still alive until `onClosed`; every other outcome ended with its process.
          if (!(outcome.kind === "transport_failed" && outcome.outcomeUnknown)) release();
        }, release)
        .finally(() => skillChecks.delete(target))
        .catch(() => {});
    }
    return projected(c, "skill check", await running, (reply) => {
      const view = skillCheckView(reply);
      // Only a check that came back readable counts as "the skill went through the check" (AS-14).
      if (view !== null && SKILL_NAME_RE.test(view.skill)) deps.skillCheckLedger?.record(view.skill);
      return view;
    });
  });

  app.post("/api/org/assistants/skill-check-task", capBody, deps.operatorGuard, async (c) => {
    const body = (await c.req.json().catch(() => null)) as { skill?: unknown; control?: unknown } | null;
    const skill = body?.skill;
    if (typeof skill !== "string" || !SKILL_NAME_RE.test(skill)) return c.json({ error: "invalid_skill" }, 400);
    const control = body?.control;
    if (control !== undefined && typeof control !== "boolean") return c.json({ error: "invalid_control" }, 400);
    const broken = brokenState(c);
    if (broken) return broken;
    const read = readState(deps.leadsRoot);
    if (read.ok) {
      const assistants = read.state.assistants ?? {};
      // Leadwright resolves an existing assistant id before trying a skill name.
      const original = Object.hasOwn(assistants, skill) ? assistants[skill].skill : skill;
      const owners = Object.values(assistants).filter((assistant) => assistant.status !== "archived" && assistant.skill === original);
      if (owners.length > 1) return c.json({ error: "shared_skill_model_task_refused" }, 409);
    }
    const args = ["skill", "check-task", "create", skill, "--require-snapshot", ...(control === true ? ["--control", "on"] : [])];
    const outcome = await runOperatorCli(deps.leadwrightCheckoutRoot, args, {
      ...operatorOptions, timeoutMs: 90_000,
      requiredCommandUsage: "skill check-task create <assistant|skill> [--control on] [--require-snapshot]",
    });
    if (outcome.kind === "transport_failed" && outcome.code === "command_unsupported")
      return c.json({ error: "skill_snapshot_update_needed" }, 503);
    return projected(c, "skill check-task create", outcome, checkTaskCreatedView, true);
  });

  app.get("/api/org/assistants/skill-check-task/:taskId", async (c) => {
    const taskId = c.req.param("taskId");
    if (!TASK_ID_RE.test(taskId)) return c.json({ error: "invalid_task_id" }, 400);
    const broken = brokenState(c);
    if (broken) return broken;
    const outcome = await runCli(deps.leadwrightCheckoutRoot, ["skill", "check-task", "result", taskId], cliOptions);
    return projected(c, "skill check-task result", outcome, checkTaskResultView);
  });

  app.post("/api/org/assistants", capBody, deps.operatorGuard, async (c) => {
    const body = (await c.req.json().catch(() => null)) as { id?: unknown; record?: unknown; startDaemon?: unknown; watcher?: unknown } | null;
    const id = body?.id;
    const record = body?.record;
    if (body?.startDaemon !== undefined && typeof body.startDaemon !== "boolean") return c.json({ error: "invalid_daemon_action" }, 400);
    if (typeof id !== "string" || !ASSISTANT_ID_RE.test(id)) return c.json({ error: "invalid_assistant_id" }, 400);
    if (typeof record !== "object" || record === null || Array.isArray(record)) return c.json({ error: "invalid_record" }, 400);
    if (body?.watcher !== undefined && body.watcher !== true) return c.json({ error: "invalid_record" }, 400);
    const watcher = body?.watcher === true;
    const extra = Object.keys(record).filter((k) => !WIZARD_RECORD_KEYS.has(k) || (!watcher && k === "watcherFocus"));
    if (extra.length > 0) return c.json({ error: "invalid_record", fields: extra.slice(0, 10) }, 400);
    const shared=(record as Record<string,unknown>).sharedSkills;
    const suggestions=(record as Record<string,unknown>).setupSuggestions;
    if(suggestions!==undefined&&!setupSuggestions(suggestions))return c.json({error:"invalid_setup_suggestions"},400);
    const focus=(record as Record<string,unknown>).learningFocus;
    if (focus!==undefined && !learningFocus(focus)) return c.json({error:"invalid_focus"},400);
    if(shared !== undefined && (watcher || !sharedSkillRefs(shared))) return c.json({error:"invalid_shared_skills"},400);
    if (JSON.stringify(record).length > MAX_RECORD_CHARS) return c.json({ error: "record_too_large" }, 413);
    const broken = brokenState(c);
    if (broken) return broken;
    const outcome = await runOperatorCli(deps.leadwrightCheckoutRoot, ["state", watcher ? "create-watcher" : "create", id], { ...operatorOptions, input: { record },
      ...(watcher ? { requiredCommandUsage: "state create-watcher <id> --stdin" } : {}), ...(shared !== undefined ? { requiredSharedSkillsVersion:1 } : {}), ...(focus!==undefined?{requiredLearningFocusVersion:1}:{}), ...(suggestions!==undefined?{requiredCreatorSuggestionsVersion:1}:{}) });
    const created = (reply: Parameters<typeof assistantCreatedView>[0]) => {
      const assistant = assistantCreatedView(reply);
      return assistant?.id === id && (!watcher || assistant.stage === "watches") ? assistant : null;
    };
    if (body?.startDaemon === true && outcome.kind === "ok") {
      const assistant = created(outcome.reply);
      if (assistant === null) return c.json({ error: "leadwright_reply_invalid", outcomeUnknown: true }, 502);
      const daemon = await runOperatorCli(deps.leadwrightCheckoutRoot, ["daemon", "start"], operatorOptions)
        .then(daemonView, () => ({ status: "unknown" }) as const);
      return c.json({ ...assistant, daemon });
    }
    return projected(c, watcher ? "state create-watcher" : "state create", outcome, created, true);
  });

  return app;
}
