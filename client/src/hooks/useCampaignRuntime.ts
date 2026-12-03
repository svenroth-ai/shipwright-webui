/*
 * useCampaignRuntime — which runtime a campaign launch runs under
 * (iterate-2026-12-03-campaign-runtime-select).
 *
 * A campaign needs Claude's slash commands, so only the CODEXTENDER flavour of
 * Codex can run one (Claude underneath, via the local proxy); pure "light"
 * Codex stays blocked server-side (`codex_campaign_unsupported`). The choice is
 * therefore offered only when the global setting says BOTH runtimes are
 * available AND the integration mode is codextender. Otherwise nothing is sent
 * and the task keeps the server default (Claude) — except codex_only +
 * codextender, where Codex is the only runtime and is sent explicitly.
 */

import { useState } from "react";

import type { RuntimeValue } from "../components/external/RuntimeToggle";
import { useSettings } from "./useSettings";

export interface CampaignRuntime {
  /** Show the Claude / Codex (Codextender) picker. */
  selectable: boolean;
  runtime: RuntimeValue;
  setRuntime: (r: RuntimeValue) => void;
  /** What to send with createTask — undefined keeps the server default. */
  effective: RuntimeValue | undefined;
}

export function useCampaignRuntime(): CampaignRuntime {
  const { data: settings } = useSettings();
  const codextender = settings?.codexIntegrationMode === "codextender";
  const availability = settings?.codexAvailability ?? "both";
  const selectable = codextender && availability === "both";
  const [picked, setPicked] = useState<RuntimeValue | null>(null);
  const seed: RuntimeValue = settings?.runtimeDefault === "codex" ? "codex" : "claude";
  const runtime = picked ?? seed;
  const effective: RuntimeValue | undefined = selectable
    ? runtime
    : codextender && availability === "codex_only"
      ? "codex"
      : undefined;
  return { selectable, runtime, setRuntime: setPicked, effective };
}
