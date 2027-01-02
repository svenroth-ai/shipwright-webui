/*
 * Settings — minimal stub for Plan D'' variant-a.
 *
 * The pre-Plan-D'' SettingsPage managed chat-mode / autonomy / phase-mapping
 * / model selector config. All of those vanish in the external-launch
 * architecture (the user's own Claude client owns them).
 *
 * iterate-2026-06-14-actions-config-ux — the stale "Launcher preferences"
 * stub card was removed (it described a "Copy command launcher" that no
 * longer exists; Launch/Resume auto-execute via the embedded-terminal header
 * CTA, ADR-068-A1). The page now hosts only the actions-config surface.
 *
 * Iterate 3 remediation v2 Phase 0 (2026-04-21) — visual rebuild:
 *   - Sidebar-consistent header (matches InboxPage: 24px/700 title +
 *     muted subtitle, 20px/32px padding, surface bg + bottom border).
 *   - Content wrapped in .page-container (1280 max-width, centered).
 *   - Each settings group is a warm-beige card (surface bg, border,
 *     shadow-sm, 20px padding). No neutral-* / gray-* classes.
 *   - No new CSS tokens introduced — only palette tokens already in
 *     index.css are used.
 *
 * iterate-20260430-actions-upload-ui (FR-01.27) — the static "Configure
 * actions" paragraph is replaced by <ActionsConfigCard />, which lists
 * every registered project with a state badge + file picker + reset.
 *
 * FR-01.38: `/settings` is a list of the cards and `/settings/<id>` shows one of
 * them. A phone shows the list as a page, with a back arrow; a tablet or desktop
 * shows the same list as a side navigation beside the chosen card (the first
 * card when no id is given).
 *
 * The cards are grouped "General" and "Clients", with one section per client.
 * Those headings stand on the page, above the white cards.
 */
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useParams } from "react-router-dom";

import { useProjects } from "../hooks/useProjects";
import { ActionsConfigCard } from "../components/settings/ActionsConfigCard";
import { TerminalSettingsCard } from "../components/settings/TerminalSettingsCard";
import { StandaloneViewCard } from "../components/settings/StandaloneViewCard";
import { ReminderMailCard } from "../components/settings/ReminderMailCard";
import { CodexSettingsCard } from "../components/settings/CodexSettingsCard";
import { ClientsSettingsCard } from "../components/settings/ClientsSettingsCard";
import { ClaudeSettingsCard } from "../components/settings/ClaudeSettingsCard";
import { InstallAppCard } from "../components/settings/InstallAppCard";
import { StackProfilesCard } from "../components/settings/StackProfilesCard";
import { TaskStatesCard } from "../components/settings/TaskStatesCard";
import { DictationSettingsCard } from "../components/settings/DictationSettingsCard";
import { LeadwrightSettingsCard } from "../components/settings/LeadwrightSettingsCard";
import { SettingsPhoneList } from "../components/settings/SettingsPhoneList";
import { SettingsSideNav } from "../components/settings/SettingsSideNav";
import { SETTINGS_GROUPS, visibleSettingsSections, type SettingsSection, type SettingsSectionId } from "../components/settings/settingsSections";
import { useWidthClass } from "../hooks/useWidthClass";
import { useStandaloneView } from "../lib/standaloneView";
import { useInstallMode } from "../lib/installApp";
import { PageHead } from "../components/common/PageHead";
import type { Project } from "../types";

const CARDS: Record<SettingsSectionId, (projects: Project[], active: boolean) => ReactNode> = {
  // Reminder mail (W4): server-side, off by default; the password is write-only.
  "reminder-mail": () => <ReminderMailCard />,
  // GitHub #660 — user-maintained Task-state list (separate from the session state).
  "task-states": () => <TaskStatesCard />,
  // Terminal preferences (client-local).
  terminal: () => <TerminalSettingsCard />,
  // Standalone view — hide Triage + Ship's Log (per browser).
  "standalone-view": () => <StandaloneViewCard />,
  // Which clients a task can use, then one card per client.
  clients: () => <ClientsSettingsCard />,
  claude: () => <ClaudeSettingsCard />,
  codex: (_projects, active) => <CodexSettingsCard active={active} />,
  // Custom stack profiles (project / user / built-in) via the resolver.
  "stack-profiles": (projects) => <StackProfilesCard projects={projects} />,
  // FR-01.27 — per-project actions.json upload + reset.
  actions: (projects) => <ActionsConfigCard projects={projects} />,
  dictation: (_projects, active) => <DictationSettingsCard active={active} />,
  leadwright: (_projects, active) => <LeadwrightSettingsCard active={active} />,
  // Installing the app (unit pwa): offered only where the browser can install it.
  "install-app": () => <InstallAppCard />,
};

/** The headings above a card: its group on a wide screen, and the client it belongs to (or "Clients"). */
function SectionHeading({ section, phone }: { section: SettingsSection; phone: boolean }) {
  const group = SETTINGS_GROUPS.find((g) => g.id === section.group)!;
  // A phone names the General group in its list already; its card page needs no second caption.
  const showGroup = !phone || section.id === "clients";
  if (!showGroup && !section.client) return null;
  const Client = showGroup ? "h3" : "h2";
  return (
    <div className="settings-section-head">
      {showGroup && <h2 className="more-group">{group.label}</h2>}
      {section.client && <Client className="settings-client-title">{section.label}</Client>}
    </div>
  );
}

export default function SettingsPage() {
  const { data: projects = [] } = useProjects();
  const standaloneView = useStandaloneView();
  const phone = useWidthClass() === "compact";
  const { section } = useParams();
  const installMode = useInstallMode();
  const sections = visibleSettingsSections(standaloneView, installMode === "prompt" || installMode === "steps");
  // An unknown or hidden card id falls back to the phone's list, and to the first card on a wider screen.
  const chosen = sections.find((s) => s.id === section);
  const open = phone ? chosen : undefined;
  const active = phone ? chosen : (chosen ?? sections[0]);
  const list = phone && !open;
  // Cards a wide screen showed at this address stay mounted, hidden, when the
  // phone turns upright, so a rotation never drops typed input. Going to another
  // address lets them go, like leaving a page.
  const address = section ?? "";
  const [wideAt, setWideAt] = useState<string | null>(null);
  const keptAt = !phone ? address : wideAt === address ? wideAt : null;
  if (keptAt !== wideAt) setWideAt(keptAt);
  const mounted = keptAt !== null ? sections : open ? [open] : [];
  // Each phone page starts at the top. Not a `key` on the body: that would remount
  // the cards, and drop typed input, when a rotation changes the width class.
  const body = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (body.current) body.current.scrollTop = 0;
  }, [section]);
  const back = phone
    ? open
      ? { to: "/settings", label: "Back to Settings" }
      : { to: "/more", label: "Back to More" }
    : undefined;

  return (
    <div
      className="flex h-full flex-col"
      style={{ background: "var(--color-bg)" }}
      data-testid="settings-page"
    >
      {/* A05: shared <PageHead> — 92px anthracite bar, uniform across pages. The
          sub-line (13px --muted) reads light on taupe via the .on-photo flip. */}
      <PageHead
        title={open ? open.label : "Settings"}
        sub={phone ? undefined : "Preferences for this Command Center"}
        back={back}
        testId="settings-header"
      />

      {/* Body — Settings was the LAST route that let its overflow escape to the
          shell scroller (iterate-2026-07-21-mac-titlebar-right-clip). That made
          /settings the one route growing a shell scrollbar, which both inset its
          title bar and sprang the content width when you left the page. This
          `flex-1 overflow-y-auto` wrapper is the same body Diagnostics / Inbox /
          Projects / Triage / Ship's Log already use: the bar stays put, the
          content scrolls under it. Block flow inside (NOT a flex column), so
          DO-NOT #24's `[&>*]:shrink-0` does not apply — that utility would be
          inert here and only imply a flex context that does not exist.
          .page-container (inside) centers to 1280px and applies 24px horizontal
          padding; the vertical padding gives breathing room under the header. */}
      <div ref={body} className="flex-1 overflow-y-auto settings-scroll-body" data-testid="settings-scroll-body">
        <div
          className={`page-container phone-gutter settings-cards ${phone ? "flex flex-col gap-4" : "flex items-start gap-6"}`}
          style={{ paddingTop: "24px", paddingBottom: "24px" }}
        >
          {!phone && <SettingsSideNav sections={sections} activeId={active?.id} groupLabels={Object.fromEntries(SETTINGS_GROUPS.map((g) => [g.id, g.label]))} />}
          <div className={phone ? "contents" : "settings-card-area"} data-testid="settings-card-area">
          {list && <SettingsPhoneList projects={projects} standaloneView={standaloneView} />}
          {mounted.map((s) => {
            const shown = s.id === active?.id;
            // A phone's `contents` keeps the card the flex child; a wide screen puts headings and card on one panel.
            // `hidden` takes a card out of view, focus and the a11y tree.
            return (
              <div key={s.id} className={shown ? (phone ? "contents" : "settings-group-panel") : undefined} hidden={!shown}>
                <SectionHeading section={s} phone={phone} />
                {CARDS[s.id](projects, shown)}
              </div>
            );
          })}
          </div>
        </div>
      </div>
    </div>
  );
}
