/*
 * ScopedIteratePromptbox — "What do you want to change?" → a scoped plan card →
 * one Go (A16, FR-01.60). Deliberately NOT the four-question Intent Wizard:
 * Shipwright already knows the project (Fable B6), so this is the shorter
 * altitude — a brief, a plan preview, and launch.
 *
 * Architecture fences (assert, never relax):
 *   - Rule 1 / DO-NOT #19: the WebUI spawns NOTHING. "Go" is an explicit CTA
 *     click → the server builds the command (core/launcher.ts) → it is handed to
 *     the embedded terminal via the pending-auto-launch sessionStorage key
 *     (writePendingAutoLaunch), byte-identical to the wizard's create→launch.
 *   - DO-NOT #11: the action + its command come from the actions manifest
 *     (`useProjectActions`) — NEVER a hardcoded slash-command or phase string.
 *     `new-iterate` is a stable WebUI action id (used across the codebase); the
 *     slash-command itself lives in the manifest's `command_template`.
 *   - Provenance honesty (AC4): the plan card does NOT invent a plan. There is
 *     no client-side sizing engine, so complexity / FRs / risk / tests all
 *     render "—" — never a plausible guess. Shipwright sizes the change when the
 *     iterate starts.
 */

import { Fragment, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import * as Dialog from "@radix-ui/react-dialog";
import { Play, Sparkles, X } from "lucide-react";

import { useProjectActions } from "../../hooks/useProjectActions";
import { createTask, launchExternalTask } from "../../lib/externalApi";
import { commandsOf, launchErrorText } from "../../lib/launchResult";
import { writePendingAutoLaunch } from "../wizard/IntentWizard/useWizardLaunch";
import { readInputMode } from "../../lib/widthClass";
import { FormDialog } from "../common/FormDialog";
import type { Project } from "../../types";

const DASH = "—";
/** After this wait the plan card may be closed although the launch has not answered. */
const LAUNCH_PATIENCE_MS = 30_000;
/** The scoped-plan fields. No client sizing source → every value is "—" (AC4). */
const PLAN_FIELDS = ["Complexity", "Affected FRs", "Risk flags", "Est. tests", "Phases"] as const;

export function ScopedIteratePromptbox({ project }: { project: Project }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data: actions } = useProjectActions(project.id);
  const inputRef = useRef<HTMLInputElement>(null);
  const [brief, setBrief] = useState("");
  const [planOpen, setPlanOpen] = useState(false);
  const [launching, setLaunching] = useState(false);
  // State lags one render: the ref is what stops a second send of a fast double tap.
  const sending = useRef(false);
  // A task already created for this brief: a retry after a failed launch must
  // launch that one, not create a second card.
  const created = useRef<{ brief: string; taskId: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  // A launch that never answers must not trap the person in the card.
  const [overdue, setOverdue] = useState(false);
  const patience = useRef<ReturnType<typeof setTimeout>>(undefined);
  const sentBrief = useRef("");
  // Card closed or page left while pending: a late answer must not pull the
  // person to the task or hand a command to the terminal.
  const left = useRef(false);
  useEffect(() => {
    left.current = false;
    return () => {
      left.current = true;
      clearTimeout(patience.current);
    };
  }, []);

  // The focus given on load draws no ring; any focus the person gives (also a
  // tap, where nothing is focused on load) does.
  const [quietFocus, setQuietFocus] = useState(false);
  // Auto-focus the input on load (§5.2) — with a mouse only: on touch it would
  // open the on-screen keyboard over the page (FR-01.38).
  useEffect(() => {
    if (readInputMode() !== "mouse") return;
    setQuietFocus(true);
    inputRef.current?.focus();
  }, []);

  const iterateAction = actions?.actions.find((a) => a.id === "new-iterate");
  const change = iterateAction?.label === "New change";
  // Planning from here would start a 1.0 iterate (no 1.0 action on a 2.0 project).
  const sw = project.settings?.shipwrightVersion === "2.0";
  const heading = change ? "New change · scoped plan" : "New iterate · scoped plan";

  function openPlan() {
    if (sw || brief.trim().length === 0) return;
    // Back on the card of the pending brief: its answer counts again.
    if (sending.current) left.current = brief.trim() !== sentBrief.current;
    setError(null);
    setPlanOpen(true);
  }

  function setCard(next: boolean) {
    if (!next && sending.current) {
      if (!overdue) return;
      left.current = true;
    }
    setPlanOpen(next);
  }

  /** The request answered: a new send is possible again. */
  function settle() {
    clearTimeout(patience.current);
    sending.current = false;
    setLaunching(false);
    setOverdue(false);
  }

  async function go() {
    const text = brief.trim();
    if (!text || !iterateAction || sending.current) return;
    sending.current = true;
    sentBrief.current = text;
    left.current = false;
    patience.current = setTimeout(() => setOverdue(true), LAUNCH_PATIENCE_MS);
    setLaunching(true);
    setError(null);
    try {
      if (created.current?.brief !== text) {
        const task = await createTask({
          title: text.slice(0, 80),
          cwd: project.path,
          projectId: project.id,
          actionId: iterateAction.id,
          description: text,
        });
        created.current = { brief: text, taskId: task.taskId };
      }
      if (left.current) return settle();
      const { taskId } = created.current;
      const answer = await launchExternalTask(taskId, {
        actionId: iterateAction.id,
        description: text,
      });
      const commands = commandsOf(answer);
      if (answer.task) qc.setQueryData(["external-task", taskId], answer.task); // the launch may have made it a terminal task (R-17): the page must not open on a stale one
      void qc.invalidateQueries({ queryKey: ["external-tasks"] });
      if (left.current) return settle();
      clearTimeout(patience.current);
      if (commands) writePendingAutoLaunch(taskId, commands); // a chat answer has no command
      navigate(`/tasks/${taskId}`);
    } catch (err) {
      // The task is gone: a retry must create a new one, not launch this id again.
      // launchTask throws a plain Error("HTTP <status> <url>: <body>"), no .status.
      if (err instanceof Error && err.message.startsWith("HTTP 404 ")) created.current = null;
      setError(err instanceof Error ? launchErrorText(err) : "Launch failed");
      settle();
    }
  }

  return (
    <>
      <div
        className="promptbox glass-card"
        data-testid="shipslog-promptbox"
        data-quiet={quietFocus || undefined}
        onBlur={() => setQuietFocus(false)}
      >
        <Sparkles className="pb-icon" size={20} aria-hidden="true" />
        <input
          ref={inputRef}
          value={brief}
          data-testid="shipslog-promptbox-input"
          aria-label="What do you want to change?"
          placeholder="What do you want to change? e.g. &lsquo;add rate-limit headers to the media route&rsquo;"
          onChange={(e) => setBrief(e.target.value)}
          onKeyDown={(e) => {
            // Not while an input method is still composing the word. preventDefault:
            // the same key press must not activate the dialog's first button.
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              openPlan();
            }
          }}
        />
        <button
          type="button"
          data-testid="shipslog-promptbox-plan"
          disabled={sw || brief.trim().length === 0}
          onClick={openPlan}
          className="btn-primary sl-plan-btn"
        >
          <Play size={16} aria-hidden="true" /> Plan it
        </button>
      </div>

      <FormDialog
        describedBy={null}
        open={planOpen}
        // Escape, overlay, X and the sheet's close all arrive here: none of them
        // closes the card while a launch is on its way (until it is overdue).
        onOpenChange={setCard}
        testId="shipslog-plan-card"
        title={heading}
        subtitle={`\u201C${brief.trim()}\u201D`}
        ground="plain"
        fit
        className="fixed top-1/2 left-1/2 z-50 w-[560px] max-w-[min(92vw,var(--safe-w))] -translate-x-1/2 -translate-y-1/2 rounded-[var(--radius-card)] bg-[var(--color-surface)] shadow-[var(--shadow-modal)]"
        header={
          <div className="flex items-start justify-between px-6 pt-6">
            <div className="min-w-0">
              <p className="text-[12px] font-semibold uppercase tracking-wide text-[var(--color-muted)]">
                {heading}
              </p>
              <Dialog.Title className="mt-1 text-lg font-semibold text-[var(--color-text)]">
                &ldquo;{brief.trim()}&rdquo;
              </Dialog.Title>
            </div>
            <Dialog.Close asChild>
              <button type="button" aria-label="Close" className="sl-icon-btn">
                <X size={18} />
              </button>
            </Dialog.Close>
          </div>
        }
      >
        <form className="sl-plan" onSubmit={(e) => e.preventDefault()}>
          <div className="sl-plan-body">
            <p>
              Shipwright sizes this when the iterate starts — it already knows the
              project, so there are no setup questions. It fills in the scope below
              from the run itself.
            </p>

            <dl>
              {PLAN_FIELDS.map((f) => (
                <Fragment key={f}>
                  <dt>{f}</dt>
                  <dd data-testid={`shipslog-plan-${f.toLowerCase().replace(/[^a-z]+/g, "-")}`}>{DASH}</dd>
                </Fragment>
              ))}
            </dl>

            {!iterateAction && (
              <p className="sl-plan-error" data-testid="shipslog-plan-noaction">
                This project has no iterate action configured, so it can&rsquo;t be launched from here.
              </p>
            )}
            {error && (
              <p className="sl-plan-error" role="alert" data-testid="shipslog-plan-error">
                {error}
              </p>
            )}
          </div>

          <div className="sl-plan-foot">
            <button type="button" data-testid="shipslog-plan-cancel" className="btn-outline" disabled={launching && !overdue} onClick={() => setCard(false)}>
              Cancel
            </button>
            <button
              type="button"
              data-testid="shipslog-plan-go"
              disabled={!iterateAction || launching}
              onClick={go}
              className="btn-primary"
            >
              <Play size={16} className="shrink-0" aria-hidden="true" /> <span>{launching ? "Starting…" : change ? "Start change" : "Start iterate"}</span>
            </button>
          </div>
        </form>
      </FormDialog>
    </>
  );
}
