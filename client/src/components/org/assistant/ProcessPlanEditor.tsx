import { MenuSelect } from "../../common/MenuSelect";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ChevronRight, ChevronUp, Plus } from "lucide-react";
import type { AssistantPageView } from "../../../lib/assistantApi";
import { ApiError } from "../../../lib/externalApi";
import { saveWorkPlan, workKey, type ProcessStep, type WorkSnapshot } from "../../../lib/workApi";
export const roles = { create: "Create", check: "Check", advice: "Advise", final: "Final decision" };
type DraftStep = ProcessStep & { filter: string };

export function capabilityName(work: WorkSnapshot, step: ProcessStep) {
  return (
    work.capabilities
      ?.find((row) => row.assistant === step.assistant)
      ?.capabilities.find((cap) => cap.id === step.capability)?.name ?? "Capability unavailable"
  );
}

export function PlanEditor({
  view,
  work,
  nameOf,
  close,
  finalLabel,
}: {
  view: AssistantPageView;
  work: WorkSnapshot;
  nameOf: (id: string) => string;
  close: () => void;
  finalLabel: string;
}) {
  const [rev] = useState(work.rev);
  const [steps, setSteps] = useState<DraftStep[]>(() =>
    (work.workPlan ?? []).map((step) => ({ ...step, filter: step.values.join(", ") })),
  );
  const [adding, setAdding] = useState(false);
  const finalId = view.approver?.id ?? "you";
  const options = (work.capabilities ?? []).flatMap((person) =>
    person.capabilities.flatMap((cap) => {
      const allowed: ProcessStep["role"][] =
        person.assistant === finalId ? ["final"] : ["create", "check", "advice"];
      return allowed.map((role) => ({
        assistant: person.assistant,
        capability: cap.id,
        role,
        scope: "all" as const,
        values: [],
        filter: "",
        label: `${nameOf(person.assistant)} · ${cap.name}`,
      }));
    }),
  );
  const allowed = options.filter((option) => {
    if (steps.some((step) => step.assistant === option.assistant)) return false;
    if (steps[0]?.role !== "create") return option.role === "create";
    if (option.role === "create") return false;
    if (option.assistant === view.id) return option.role === "check";
    return true;
  });
  const optionKey = (option: Pick<ProcessStep, "assistant" | "capability" | "role">) =>
    JSON.stringify([option.assistant, option.capability, option.role]);
  const payload = steps.map(({ filter, ...step }) => ({
    ...step,
    values:
      step.scope === "all"
        ? []
        : filter.split(",").map((value) => value.trim().toLowerCase().replace(/^\./, "")),
  }));
  const missingCapability = payload.some(
    (step) =>
      !options.some(
        (option) =>
          option.assistant === step.assistant &&
          option.capability === step.capability &&
          option.role === step.role,
      ),
  );
  const invalidFilters = payload.some(
    (step) =>
      step.scope !== "all" &&
      (step.values.length > 32 ||
        new Set(step.values).size !== step.values.length ||
        !step.values.every((value) => /^[a-z0-9][a-z0-9_-]{0,39}$/.test(value))),
  );
  const valid =
    steps.length === 0 ||
    (steps.length >= 2 &&
      steps[0].role === "create" &&
      steps[0].scope === "all" &&
      steps.at(-1)?.role === "final" &&
      steps.at(-1)?.scope === "all" &&
      steps.filter((step) => step.role === "final").length === 1 &&
      steps.at(-1)?.assistant === finalId &&
      finalId !== view.id &&
      new Set(steps.map((step) => step.assistant)).size === steps.length &&
      steps.every(
        (step, index) =>
          index === 0 ||
          index === steps.length - 1 ||
          ((step.role === "check" || step.role === "advice") &&
            (step.assistant !== view.id || (index === 1 && step.role === "check"))),
      ) &&
      !missingCapability &&
      !invalidFilters);
  const guidance =
    !options.some((option) => option.role === "create") && steps[0]?.role !== "create"
      ? "No eligible creator. Check skill capabilities and communication access."
      : !options.some((option) => option.role === "final")
        ? "The configured approver is unavailable. Check Approved by, stage and communication access."
        : missingCapability
          ? "A selected capability is unavailable. Remove that step and choose an available one."
          : invalidFilters
            ? "Enter unique file extensions or result types, separated by commas."
            : !valid
              ? "Complete the creation and final decision steps before saving."
              : undefined;
  const cache = useQueryClient();
  const save = useMutation({
    mutationFn: () => saveWorkPlan(view.id, rev, payload),
    retry: false,
    onSuccess: async () => {
      await cache.invalidateQueries({ queryKey: workKey(view.id) });
      close();
    },
  });
  const stale = save.error instanceof ApiError && save.error.status === 412;
  function change(index: number, patch: Partial<DraftStep>) {
    setSteps((rows) => rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  }
  function move(index: number, offset: number) {
    setSteps((rows) => {
      const next = [...rows];
      [next[index], next[index + offset]] = [next[index + offset], next[index]];
      return next;
    });
  }
  return (
    <fieldset className="work-plan-editor" disabled={save.isPending}>
      <p className="work-muted">Choose who does what, in order. Select a step to change it.</p>
      <ol className="work-plan-rows">
        {steps.map((step, index) => (
          <li key={index}>
            <span className="work-plan-number">{index + 1}</span>
            <details>
              <summary>
                <strong>{nameOf(step.assistant)}</strong>
                <span>
                  {step.role === "final" ? finalLabel : roles[step.role]}
                  {step.assistant !== "you" && <> · {capabilityName(work, step)}</>}
                </span>
                <ChevronRight className="work-plan-chevron" size={18} aria-hidden="true" />
              </summary>
              <div className="work-plan-options">
                {index > 0 && step.role !== "final" && (
                  <label>
                    When
                    <MenuSelect aria-label="When" className="org-control"
                      value={step.scope}
                      onChange={nextValue => change(index, { scope: nextValue as ProcessStep["scope"], filter: "" })
                      }
                    >
                      <option value="all">Every output</option>
                      <option value="extensions">Selected file extensions</option>
                      <option value="types">Declared result types</option>
                    </MenuSelect>
                  </label>
                )}
                {step.scope !== "all" && (
                  <label>
                    Values (comma-separated)
                    <input value={step.filter} onChange={(e) => change(index, { filter: e.target.value })} />
                  </label>
                )}
                <div className="work-plan-actions">
                  {index > 1 && step.role !== "final" && steps[index - 1].assistant !== view.id && (
                    <button
                      type="button"
                      className="ax-btn2"
                      onClick={() => move(index, -1)}
                      aria-label="Move step up"
                    >
                      <ChevronUp size={16} />
                    </button>
                  )}
                  {index > 0 &&
                    index < steps.length - 1 &&
                    step.assistant !== view.id &&
                    steps[index + 1].role !== "final" && (
                      <button
                        type="button"
                        className="ax-btn2"
                        onClick={() => move(index, 1)}
                        aria-label="Move step down"
                      >
                        <ChevronDown size={16} />
                      </button>
                    )}
                  <button
                    type="button"
                    className="ax-btn2"
                    onClick={() => setSteps((rows) => rows.filter((_, i) => i !== index))}
                  >
                    Remove
                  </button>
                </div>
              </div>
            </details>
          </li>
        ))}
      </ol>
      {adding ? (
        <div className="work-plan-chooser">
          <label className="work-select">
            Choose a step
            <MenuSelect aria-label="Choose a step" className="org-control"
              autoFocus
              value=""
              onChange={nextValue => {
                const option = allowed.find((row) => optionKey(row) === nextValue);
                if (!option) return;
                const step = {
                  assistant: option.assistant,
                  capability: option.capability,
                  role: option.role,
                  scope: option.scope,
                  values: option.values,
                  filter: option.filter,
                };
                setSteps((rows) => {
                  const finalIndex = rows.findIndex((row) => row.role === "final");
                  const position =
                    rows[0]?.role !== "create"
                      ? 0
                      : step.assistant === view.id
                        ? 1
                        : finalIndex < 0
                          ? rows.length
                          : finalIndex;
                  return [...rows.slice(0, position), step, ...rows.slice(position)];
                });
                setAdding(false);
              }}
            >
              <option value="">Select assistant and capability</option>
              {Object.entries(roles)
                .filter(([role]) => allowed.some((option) => option.role === role))
                .map(([role, label]) => (
                  <optgroup key={role} label={role === "final" ? finalLabel : label}>
                    {allowed.map((option) =>
                      option.role === role ? (
                        <option key={optionKey(option)} value={optionKey(option)}>
                          {option.label}
                        </option>
                      ) : null,
                    )}
                  </optgroup>
                ))}
            </MenuSelect>
          </label>
          <button type="button" className="ax-btn2" onClick={() => setAdding(false)}>
            Close chooser
          </button>
        </div>
      ) : (
        <button
          type="button"
          className="ax-btn2 work-plan-add"
          disabled={steps.length >= 12 || allowed.length === 0}
          onClick={() => setAdding(true)}
        >
          <Plus size={19} strokeWidth={2.8} /> Add step
        </button>
      )}
      {guidance && (
        <p className="work-muted" role="status">
          {guidance}
        </p>
      )}
      {save.isError && (
        <p role="alert">
          {stale
            ? "The process changed in another tab. Your edits are still here. Reopen the editor before saving."
            : "Could not save the process. Check the selected capabilities and assistant rights."}
        </p>
      )}
      <div className="work-plan-actions">
        <button type="button" className="ax-btn2" disabled={save.isPending} onClick={close}>
          Cancel
        </button>
        <button
          type="button"
          className="btn-primary"
          disabled={!valid || save.isPending || stale}
          onClick={() => save.mutate()}
        >
          {save.isPending ? "Saving…" : "Save process"}
        </button>
      </div>
    </fieldset>
  );
}
