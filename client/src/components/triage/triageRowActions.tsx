/*
 * The actions of one triage row (FR-01.38): the three-dot menu lists them all, a
 * swipe to the right shows the main one (not Start campaign), a swipe to the left
 * Snooze (Dismiss when a Fix-now task exists). Dismiss, Snooze, Promote and Edit only open their form:
 * nothing is sent from the row itself. A parked item takes none.
 */
import { ArrowUp, Check, Clock, Copy, Flag, LayoutGrid, Pencil, RotateCcw, X } from "lucide-react";

import type { ExternalTask } from "../../lib/externalApi";
import type { TriageItem } from "../../lib/triageApi";
import type { RowAction } from "../common/RowMoreMenu";
import type { TriageActionKind, TriageActionRequest } from "./triageActionContext";
import type { useTriageCardActions } from "./useTriageCardActions";
import { rowAnchor } from "./triageRowFocus";

interface Args {
  projectId: string;
  item: TriageItem;
  task: ExternalTask | undefined;
  a: ReturnType<typeof useTriageCardActions>;
  /** A write for this item is on its way. */
  writing: boolean;
  openAction: (request: TriageActionRequest) => void;
}

export function triageRowActions({ projectId, item, task, a, writing, openAction }: Args) {
  if (item.status !== "triage") return { actions: [] as RowAction[], leading: [] as string[], trailing: [] as string[] };

  const form = (kind: TriageActionKind, reason?: string) => () =>
    openAction({ kind, projectId, item, reason, anchor: rowAnchor(projectId, item.id) });
  const blocked = a.writeDisabled || a.dismissing || writing;

  const primary: Omit<RowAction, "id" | "tone"> = task
    ? { label: "Resolve", icon: <Check size={18} />, disabled: blocked, onSelect: form("resolve", `Resolved via task: ${task.title}`.slice(0, 500)) }
    : a.showCampaignCta && a.campaignStatus === "active"
      ? { label: "Go to board", icon: <LayoutGrid size={18} />, onSelect: a.goToBoard }
      : a.showCampaignCta
        ? { label: "Start campaign", icon: <Flag size={18} />, disabled: a.startingCampaign || a.writeDisabled, onSelect: () => void a.startCampaign() }
        : { label: "Fix now", icon: <RotateCcw size={18} />, disabled: a.fixNowLoading || item.sw !== undefined, onSelect: a.fixNow };

  const actions: RowAction[] = [{ id: "primary", tone: "strong", ...primary }];
  if (!task) {
    actions.push(
      { id: "promote", label: "Promote", icon: <ArrowUp size={18} />, disabled: a.writeDisabled, onSelect: form("promote") },
      { id: "snooze", label: "Snooze…", swipeLabel: "Snooze", icon: <Clock size={18} />, tone: "warn", disabled: a.writeDisabled || a.dismissing, onSelect: form("snooze") },
    );
  }
  actions.push(
    { id: "dismiss", label: "Dismiss…", swipeLabel: "Dismiss", icon: <X size={18} />, tone: "dark", danger: true, disabled: blocked, onSelect: form("dismiss") },
    { id: "edit", label: "Edit title and severity", icon: <Pencil size={18} />, disabled: a.writeDisabled, onSelect: form("edit") },
    { id: "copy", label: "Copy id", icon: <Copy size={18} />, onSelect: () => void navigator.clipboard?.writeText(item.id).catch(() => undefined) },
  );

  // Start campaign sends at once and launches work: it stays in the three-dot
  // menu, never where a stray tap after a swipe lands.
  const startsCampaign = !task && a.showCampaignCta && a.campaignStatus !== "active";
  return { actions, leading: startsCampaign ? [] : ["primary"], trailing: [task ? "dismiss" : "snooze"] };
}
