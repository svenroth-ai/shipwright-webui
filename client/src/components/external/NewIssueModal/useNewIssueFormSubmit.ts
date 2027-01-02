/*
 * Submit-callback slice for useNewIssueForm.
 *
 * This is the bit-perfectness boundary: the createPayload + launchBody
 * shapes here MUST match the pre-split snapshots (see mini-plan
 * Phase 1 — Pre-snap). All cleanup-invariant tests assert against these
 * payloads.
 *
 * The hook returns { onSubmit, submitting, error } — wrap the result and
 * forward to ModalShell. The duplicate-submit guard is the existing
 * `if (!canSubmit) return` + `submitting` setter: while a request is
 * in-flight `canSubmit` is false, so a rapid second click is a no-op.
 */

import { useCallback, useRef, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useOrgChart } from "../../../hooks/useOrgChart";
import { useQueryClient } from "@tanstack/react-query";

import {
  createTask,
  launchExternalTask,
  type ActionDefinition,
  type PhaseDefinition,
} from "../../../lib/externalApi";
import { commandsOf, launchErrorText } from "../../../lib/launchResult";
import { startSwChange, type SwBoardFields } from "../../../lib/swStart";
import type { AutonomyValue } from "../AutonomyToggle";
import type { RuntimeValue } from "../RuntimeToggle";
import type { RenderableParamSchema } from "../../../types/action-schema";
import type { Project } from "../../../types";

import {
  CODEX_PLAN_REVIEW_MODEL_PARAM_KEY,
  CODEX_REVIEW_MODEL_PARAM_KEY,
} from "./ModelTierOverrideFields";
import { explicitParamEntries } from "./paramHelpers";
import type { Mode, SubmitAction } from "./types";

export interface UseNewIssueFormSubmitInput {
  // Identity
  mode: Mode;
  action: ActionDefinition | null;
  // Form values
  title: string;
  description: string;
  autonomy: AutonomyValue;
  /**
   * Codex Light §3.5 — persisted ONLY in createPayload (task-creation
   * time), never in the separate launchBody below (deliberate difference
   * from `autonomy`, which IS re-sent per launch — see §2.1's correction).
   */
  runtime: RuntimeValue;
  leadDomain: string;
  leadPriority: "" | "P0" | "P1" | "P2" | "P3";
  leadComplexityHint: "" | "small" | "medium" | "large";
  leadTagsRaw: string;
  leadBlockedByRaw: string;
  /** "Bug fix"; read for a 2.0 project only. */
  swFix: boolean;
  /** "Re-open"; read for a 2.0 project only. */
  reopens?: { id: string };
  /** iterate-2026-11-09-triage-fixnow-task — triage item this task is started from. */
  fixNowForTriageId?: string;
  paramValues: Record<string, string | boolean>;
  paramEnabled: Record<string, boolean>;
  // Derived
  canSubmit: boolean;
  selectedProject: Project | undefined;
  currentPhase: PhaseDefinition | undefined;
  currentSchema: RenderableParamSchema[];
  showAutonomyToggle: boolean;
  showLeadDomain: boolean;
  showLeadPriority: boolean;
  showLeadComplexityHint: boolean;
  showLeadTags: boolean;
  showLeadBlockedBy: boolean;
  // Setters for surrounding state
  setSubmitting: (b: boolean) => void;
  setError: (s: string | null) => void;
  // Callbacks
  onOpenChange: (open: boolean) => void;
  onTaskCreated?: () => void;
  onToast: (msg: string, sev: "info" | "error") => void;
  writeToClipboard: (text: string) => Promise<void>;
}

export function useNewIssueFormSubmit(input: UseNewIssueFormSubmitInput) {
  const qc = useQueryClient();
  const chart=useOrgChart(false);
  const navigate = useNavigate();
  // Synchronous in-flight guard (Step 3.5 review OpenAI #3 —
  // duplicate-submit protection). The setSubmitting(true) below is async
  // (React batches), so a rapid double-click within the same event-loop
  // tick would otherwise pass the canSubmit gate twice. The ref flips
  // synchronously, blocking the second fire before the first POST returns.
  const inFlightRef = useRef(false);

  const onSubmit = useCallback(
    async (ev: FormEvent, submitAction: SubmitAction) => {
      ev.preventDefault();
      if (inFlightRef.current) return;
      if (!input.canSubmit || !input.selectedProject || !input.action) return;
      inFlightRef.current = true;
      input.setSubmitting(true);
      input.setError(null);
      try {
        // A 2.0 project has no task to create: `sw` creates the change and runs it.
        const swChange = input.mode === "new-iterate" && input.selectedProject.settings?.shipwrightVersion === "2.0";
        if (swChange && submitAction !== "save") {
          const { taskId } = await startSwChange(input.selectedProject.id, {
            title: input.title.trim(),
            description: input.description.trim(),
            client: input.runtime,
            mode: input.autonomy,
            ...(input.swFix ? { fix: true } : {}),
            ...(input.reopens ? { reopens: input.reopens.id } : {}),
            findingId: input.fixNowForTriageId, // "Fix now": the server keeps which change it became
            board: boardFields(input),
          });
          void qc.invalidateQueries({ queryKey: ["external-tasks"] });
          input.onTaskCreated?.();
          input.onOpenChange(false);
          navigate(`/tasks/${taskId}`);
          return;
        }

        // ─── createPayload ─── (bit-perfect mirror of pre-split shape)
        const createPayload: {
          title: string;
          cwd: string;
          pluginDirs: string[];
          projectId: string;
          runtime: RuntimeValue;
          phase?: string;
          actionId?: string;
          description?: string;
          domain?: string;
          assignAssistant?: true;
          priority?: "P0" | "P1" | "P2" | "P3";
          complexityHint?: "small" | "medium" | "large";
          tags?: string[];
          blockedBy?: string[];
          fixNowForTriageId?: string;
          autonomy?: AutonomyValue;
          swFix?: true;
          swReopens?: string;
        } = {
          title: input.title.trim(),
          cwd: input.selectedProject.path,
          pluginDirs: [],
          projectId: input.selectedProject.id,
          actionId: input.action.id,
          runtime: input.runtime,
        };
        if (input.mode === "new-task" && input.currentPhase) {
          createPayload.phase = input.currentPhase.id;
        }
        if (input.fixNowForTriageId) createPayload.fixNowForTriageId = input.fixNowForTriageId;
        if (input.description.trim().length > 0) {
          createPayload.description = input.description.trim();
        }
        Object.assign(createPayload, boardFields(input));
        if(submitAction==="save"&&!swChange&&input.runtime==="claude"&&createPayload.domain&&chart.data?.leads&&Object.hasOwn(chart.data.leads,createPayload.domain))createPayload.assignAssistant=true;
        if (swChange) createPayload.autonomy = input.autonomy;
        if (swChange && input.swFix) createPayload.swFix = true;
        if (swChange && input.reopens) createPayload.swReopens = input.reopens.id;
        if (input.showLeadComplexityHint && input.leadComplexityHint !== "") {
          createPayload.complexityHint = input.leadComplexityHint;
        }
        const task = await createTask(createPayload);

        if (submitAction === "save") {
          input.onTaskCreated?.();
          input.onOpenChange(false);
          input.onToast("Saved to Backlog", "info");
          return;
        }

        // ─── launchBody ─── (bit-perfect mirror of pre-split shape)
        const body: {
          description?: string;
          autonomy?: AutonomyValue;
          actionId?: string;
          phase?: string;
          phaseLabel?: string;
          parameters?: Record<string, string | boolean>;
          codexPlanReviewModel?: string;
          codexReviewModel?: string;
        } = {
          actionId: input.action.id,
        };
        if (input.description.trim()) body.description = input.description.trim();
        if (input.showAutonomyToggle) body.autonomy = input.autonomy;
        if (input.mode === "new-task" && input.currentPhase) {
          body.phase = input.currentPhase.id;
          body.phaseLabel = input.currentPhase.label;
        }
        const explicit = explicitParamEntries(
          input.currentSchema,
          input.paramValues,
          input.paramEnabled,
        );
        if (Object.keys(explicit).length > 0) body.parameters = explicit;
        // iterate-2026-09-17-codex-model-tier-parameterization — read
        // directly by reserved key, NOT via explicitParamEntries (which
        // iterates currentSchema and would never see this — it's
        // deliberately not an action-schema parameter).
        if (input.runtime === "codex") {
          const planReviewModel = trimmedCodexParam(
            input.paramValues,
            CODEX_PLAN_REVIEW_MODEL_PARAM_KEY,
          );
          if (planReviewModel) body.codexPlanReviewModel = planReviewModel;
          const reviewModel = trimmedCodexParam(
            input.paramValues,
            CODEX_REVIEW_MODEL_PARAM_KEY,
          );
          if (reviewModel) body.codexReviewModel = reviewModel;
        }
        const answer = await launchExternalTask(task.taskId, body);
        const commands = commandsOf(answer); // null: the server started the chat
        if (answer.task) qc.setQueryData(["external-task", task.taskId], answer.task); // may now be a terminal task (R-17): never open the page on a stale one
        input.onTaskCreated?.();

        // ADR-068-A1 handoff: sessionStorage is the auto-launch channel.
        // Fallback to clipboard if sessionStorage is disabled (privacy mode).
        // A chat answer has no command: nothing is stored, copied or typed (FR-01.86 unit 3, E-3).
        if (commands) {
        try {
          if (typeof window !== "undefined") {
            window.sessionStorage.setItem(
              `webui:pending-auto-launch:${task.taskId}`,
              JSON.stringify({
                commands,
                resume: false,
                ts: Date.now(),
              }),
            );
          }
        } catch {
          try {
            const isWin =
              typeof navigator !== "undefined" &&
              /win/i.test(navigator.userAgent || "");
            const copyText = isWin ? commands.powershell : commands.posix;
            await input.writeToClipboard(copyText);
            input.onToast(
              "Auto-launch unavailable — command copied to clipboard.",
              "info",
            );
          } catch {
            input.onToast(
              "Auto-launch unavailable. Open TaskDetail to copy manually.",
              "error",
            );
          }
        }
        }
        input.onOpenChange(false);
        navigate(`/tasks/${task.taskId}`);
      } catch (err) {
        input.setError(launchErrorText(err));
      } finally {
        input.setSubmitting(false);
        inFlightRef.current = false;
      }
    },
    [navigate, input, chart.data],
  );

  return { onSubmit };
}

/** Priority, area, tags and "blocked by" as the dialog offers them; empty ones are left out. */
function boardFields(input: UseNewIssueFormSubmitInput): SwBoardFields {
  const list = (raw: string) => raw.split(",").map((s) => s.trim()).filter((s) => s.length > 0);
  const out: SwBoardFields = {};
  if (input.showLeadDomain && input.leadDomain.trim()) out.domain = input.leadDomain.trim();
  if (input.showLeadPriority && input.leadPriority !== "") out.priority = input.leadPriority;
  if (input.showLeadTags && list(input.leadTagsRaw).length > 0) out.tags = list(input.leadTagsRaw);
  if (input.showLeadBlockedBy && list(input.leadBlockedByRaw).length > 0) out.blockedBy = list(input.leadBlockedByRaw);
  return out;
}

function trimmedCodexParam(
  paramValues: Record<string, string | boolean>,
  key: string,
): string {
  const raw = paramValues[key];
  return typeof raw === "string" ? raw.trim() : "";
}
