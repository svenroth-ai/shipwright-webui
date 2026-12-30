/*
 * OrgChart — "Who steers whom" at the top of the Org page (assistant-sessions
 * WU 14A, AS-8, mockup 06-org): a tree from `reports_to` / `manages` on the
 * light grey `--g100` surface, with the operator as the top node in the same
 * white style as the assistants. Every assistant node is one link to its
 * page (`/org/assistants/:id`) and shows its name, stage, state and one line;
 * an inactive assistant stays in the tree, grey with a dashed border.
 * Archived assistants never reach this component (the server leaves them off
 * the chart); the Org page lists them below it.
 *
 * The one line says what wakes the assistant. An assistant that waits for
 * the output of an inactive assistant says "Wakes on an inactive assistant"
 * (AS-18): it will not be woken until that one is switched on again.
 */

import { MessagesSquare } from "lucide-react";
import { Link } from "react-router-dom";

import { AssistantAvatar } from "./assistant/assistantBits";
import type { ReactNode } from "react";

import type { LeadRosterEntry, OrgChartLeadView, OrgChartView } from "../../lib/orgApi";

type Tone = "ok" | "warn" | "idle";
export type TeamActivity = { active: number; decisions: number; learnings: number };

function stateOf(lead: OrgChartLeadView, entry: LeadRosterEntry | undefined, activity?: TeamActivity): { text: string; tone: Tone } {
  if (lead.status === "inactive") return { text: "inactive", tone: "idle" };
  if (activity?.decisions) return {text: `${activity.decisions} ${activity.decisions === 1 ? "decision" : "decisions"} pending`, tone:"warn"};
  if (activity?.active) return {text: `${activity.active} ${activity.active === 1 ? "task" : "tasks"} in progress`, tone:"ok"};
  if (activity?.learnings) return {text: `${activity.learnings} new ${activity.learnings === 1 ? "learning" : "learnings"}`, tone:"ok"};
  switch (entry?.now.state) {
    case "running":
      return { text: "working", tone: "ok" };
    case "resting":
      return { text: "resting", tone: "idle" };
    case "needs-attention":
      return { text: "needs attention", tone: "warn" };
    default:
      return { text: "not measured", tone: "idle" };
  }
}

/** The node's one line: what wakes it. Exported for the tests. */
export function wakeLine(lead: OrgChartLeadView, chart: OrgChartView, entry: LeadRosterEntry | undefined): { text: string; warn: boolean } {
  if (lead.status === "inactive") return { text: "Inactive · wakes on nothing", warn: false };
  const { schedule, event, from } = lead.wake;
  if (from !== null) {
    const source = Object.hasOwn(chart.leads, from) ? chart.leads[from] : undefined;
    if (source?.status === "inactive") return { text: "Wakes on an inactive assistant", warn: true };
    if (source) return { text: `Wakes when ${source.name}'s output is approved`, warn: false };
    // Not on the chart: archived (or gone), so it will not wake this one either.
    return { text: "Wakes on an assistant that is not on the chart", warn: true };
  }
  if (event !== null) return { text: `Wakes on: ${event.replace(/_/g, " ")}`, warn: false };
  if (schedule !== null && entry?.cadence.measured) return { text: `Wakes ${entry.cadence.text}`, warn: false };
  return { text: "Wakes on a schedule", warn: false };
}

function byName(chart: OrgChartView) {
  return (a: string, b: string) => chart.leads[a].name.localeCompare(chart.leads[b].name) || a.localeCompare(b);
}

/**
 * Top-level assistants: no parent, or a parent that is not on the chart. Leadwright refuses a
 * reports_to cycle; should a damaged file hold one anyway, every assistant the walk from these roots
 * never reaches is added as a root too, so no assistant silently drops off the chart.
 */
function rootsOf(chart: OrgChartView): string[] {
  const sort = byName(chart);
  const roots = Object.keys(chart.leads)
    .filter((id) => {
      const parent = chart.leads[id].reports_to;
      return parent === null || !Object.hasOwn(chart.leads, parent);
    })
    .sort(sort);
  const reached = new Set<string>();
  const walk = (id: string) => {
    if (reached.has(id)) return;
    reached.add(id);
    chart.leads[id].manages.filter((c) => Object.hasOwn(chart.leads, c)).forEach(walk);
  };
  roots.forEach(walk);
  for (const id of Object.keys(chart.leads).sort(sort)) {
    if (!reached.has(id)) {
      roots.push(id);
      walk(id);
    }
  }
  return roots;
}

interface NodeProps {
  id: string;
  chart: OrgChartView;
  rosterById: Map<string, LeadRosterEntry>;
  seen: Set<string>;
  activity?: ReadonlyMap<string, TeamActivity>;
}

function ChartNode({ id, chart, rosterById, seen, activity }: NodeProps) {
  const lead = chart.leads[id];
  const entry = rosterById.get(id);
  const state = stateOf(lead, entry, activity?.get(id));
  const line = wakeLine(lead, chart, entry);
  const inactive = lead.status === "inactive";
  // Leadwright refuses a reports_to cycle; the visited set keeps a damaged file from looping here anyway.
  const children = lead.manages.filter((c) => Object.hasOwn(chart.leads, c) && !seen.has(c)).sort(byName(chart));
  const nextSeen = new Set([...seen, ...children]);
  return (
    <li>
      <div className={inactive ? "ax-node-wrap" : "ax-node-wrap has-chat"}>
      <Link
        to={`/org/assistants/${encodeURIComponent(id)}`}
        state={{ from: "/org" }}
        className={inactive ? "ax-node org-card is-off" : "ax-node org-card"}
        data-testid="org-chart-node"
        data-assistant={id}
        data-status={lead.status}
      >
        <AssistantAvatar name={lead.name} stage={lead.stage} />
        <span className="ax-node-h"><b>{lead.name}</b></span>
        <span className="ax-node-m">
          <span className={`ax-stage is-${lead.stage}`} data-testid="org-chart-node-stage">
            {lead.stage[0].toUpperCase() + lead.stage.slice(1)}
          </span>

        </span>
        <span className={`ax-node-status is-${state.tone}`} data-testid="org-chart-node-state"><i />{state.text === "working" ? "Working" : state.text === "resting" ? "Resting" : state.text === "needs attention" ? "Needs attention" : state.text}</span>
        <span className={line.warn ? "ax-node-l org-meta is-warn" : "ax-node-l org-meta sr-only"} data-testid="org-chart-node-line">
          {line.text}
        </span>
      </Link>
      {!inactive && <Link className="ax-node-chat" to={`/chat?assistant=${encodeURIComponent(id)}`} state={{from:`/org/assistants/${encodeURIComponent(id)}`}} aria-label={`Chat with ${lead.name}`}><MessagesSquare size={17} aria-hidden="true"/></Link>}
      </div>
      {children.length > 0 && (
        <ul>
          {children.map((child) => (
            <ChartNode key={child} id={child} chart={chart} rosterById={rosterById} seen={nextSeen} activity={activity} />
          ))}
        </ul>
      )}
    </li>
  );
}

export function OrgChart({ chart, roster, viewControl, footer, activity }: { chart: OrgChartView; roster: LeadRosterEntry[]; viewControl?: ReactNode; footer?: ReactNode; activity?: ReadonlyMap<string, TeamActivity> }) {
  const rosterById = new Map(roster.map((r) => [r.leadId, r]));
  const roots = rootsOf(chart);
  const seen = new Set(roots);
  return (
    <section className="org-panel" data-testid="org-chart" aria-labelledby="org-chart-h">
      <div className="org-panel-h">
        <h2 id="org-chart-h">{Object.keys(chart.leads).length} {Object.keys(chart.leads).length === 1 ? "assistant" : "assistants"}</h2>
        {viewControl}
      </div>
      <div className="ax-tree">
        <div className="ax-you org-card" data-testid="org-chart-you">
          <b>You</b>
        </div>
        {roots.length > 0 ? (
          <ul className="ax-lvl">
            {roots.map((id) => (
              <ChartNode key={id} id={id} chart={chart} rosterById={rosterById} seen={seen} activity={activity} />
            ))}
          </ul>
        ) : (
          <p className="org-chart-empty" data-testid="org-chart-empty">
            No assistants on the chart yet.
          </p>
        )}
      </div>
      {footer}
    </section>
  );
}
