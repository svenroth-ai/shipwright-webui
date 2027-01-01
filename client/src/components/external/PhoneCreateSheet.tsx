/*
 * PhoneCreateSheet — the phone's single "+" (FR-01.38). It opens one "Create"
 * bottom sheet holding every way to start that the wider header spreads over
 * Preview, Plain Claude and the "New" menu. One selected project lists its
 * actions; All Projects asks for the project first.
 */
import { useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, FolderPlus, Loader2, Play, Plus, Sparkles, Terminal } from "lucide-react";
import { useNavigate } from "react-router-dom";

import { useDialogHandoff } from "../../hooks/useDialogHandoff";
import type { ActionDefinition } from "../../lib/externalApi";
import { useStandaloneView } from "../../lib/standaloneView";
import type { Project } from "../../types";
import { Sheet } from "../common/Sheet";
import { actionVisual } from "./createActionVisuals";
import { GUIDED_WIZARD_ROUTE, REGISTER_MANUALLY_ROUTE } from "./CreateMenuIntentItems";
import { runPreview, usePreviewStarting } from "./PreviewButton";
import { ProjectActionsLoader, ProjectDot } from "./ProjectCreateCascade";

interface Common {
  isLoading?: boolean;
}
interface SingleProps extends Common {
  scope: "project";
  /** The project's actions without plain Claude. */
  actions: ActionDefinition[];
  plain: ActionDefinition | undefined;
  /** Set only for a genuinely selected project with preview enabled. */
  preview: { projectId: string; readyTimeoutSeconds: number | null } | null;
  onSelect: (action: ActionDefinition) => void;
}
interface AllProps extends Common {
  scope: "all";
  projects: Project[];
  onSelect: (action: ActionDefinition, projectId: string) => void;
}
type Props = SingleProps | AllProps;

type View = { kind: "home" } | { kind: "plain" } | { kind: "project"; project: Project };

function Entry({ testId, lead, label, sub, trail, more, disabled, onClick }: {
  testId: string;
  lead: ReactNode;
  label: string;
  sub?: string;
  trail?: string;
  more?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" className="sw-action py-2" data-testid={testId} disabled={disabled} onClick={onClick}>
      {lead}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-[16px] leading-6">{label}</span>
        {sub && <span className="text-[13px] font-normal leading-[18px] text-[var(--color-muted)]">{sub}</span>}
      </span>
      {trail && <span className="shrink-0 text-[13px] font-normal text-[var(--color-muted)]">{trail}</span>}
      {more && <ChevronRight size={16} className="shrink-0 text-[var(--color-muted)]" aria-hidden="true" />}
    </button>
  );
}

function Tile({ bg = "var(--color-muted-bg)", fg = "var(--color-text)", children }: { bg?: string; fg?: string; children: ReactNode }) {
  return (
    <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px]" style={{ background: bg, color: fg }}>
      {children}
    </span>
  );
}

function ActionEntry({ action, testId, onClick }: { action: ActionDefinition; testId: string; onClick: () => void }) {
  const v = actionVisual(action.id, action.campaign);
  const Icon = v.icon;
  return (
    <Entry
      testId={testId}
      lead={<Tile bg={v.bg} fg={v.fg}><Icon size={16} /></Tile>}
      label={action.label}
      sub={v.subtitle || action.description}
      disabled={action.disabled}
      onClick={onClick}
    />
  );
}

const Heading = ({ children }: { children: ReactNode }) => <div className="sw-action-heading uppercase tracking-wide">{children}</div>;
const Note = ({ children, className = "" }: { children: ReactNode; className?: string }) => (
  <p className={`m-0 px-3 py-2 text-[13px] text-[var(--color-muted)] ${className}`}>{children}</p>
);
const Separator = () => <div role="separator" className="mx-3 my-1 h-px shrink-0 bg-[var(--color-border)]" />;

export function PhoneCreateSheet(props: Props) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<View>({ kind: "home" });
  const navigate = useNavigate();
  const standalone = useStandaloneView();
  const preview = props.scope === "project" ? props.preview : null;
  const starting = usePreviewStarting(preview?.projectId ?? "");
  const all = props.scope === "all";

  const close = () => setOpen(false);
  const toggle = (next: boolean) => {
    setOpen(next);
    // Reopen at the start, never inside a stale project list.
    if (next) setView({ kind: "home" });
  };
  const pick = (run: () => void) => () => {
    close();
    run();
  };
  // An entry that opens a dialog opens it after the sheet has closed.
  const handoff = useDialogHandoff();
  const pickDialog = (open: () => void) => () => {
    handoff.later(open);
    close();
  };

  const back = (title: string) => (
    <button
      type="button"
      className="sw-action text-[var(--color-muted)]"
      data-testid="create-menu-phone-back"
      aria-label={`Back from ${title}`}
      autoFocus
      onClick={() => setView({ kind: "home" })}
    >
      <ChevronLeft size={16} aria-hidden="true" />
      <span className="min-w-0 truncate text-[16px] font-semibold">{title}</span>
    </button>
  );

  const home = () => {
    const lead: ReactNode[] = [];
    if (props.scope === "all") {
      if (props.projects.length > 0) {
        lead.push(
          <Entry key="plain" testId="plain-cascade-trigger" lead={<Tile><Terminal size={16} /></Tile>} label="Plain session in…" sub="Choose a project first. A chat in its folder, no skill." more onClick={() => setView({ kind: "plain" })} />,
        );
      }
    } else {
      const { plain, onSelect } = props;
      if (plain) {
        lead.push(
          <Entry key="plain" testId="plain-claude-button" lead={<Tile><Terminal size={16} /></Tile>} label="Plain session" sub="A chat in this project’s folder, no skill." onClick={pickDialog(() => onSelect(plain))} />,
        );
      }
      if (preview) {
        lead.push(
          <Entry
            key="preview"
            testId="preview-button"
            lead={<Tile>{starting ? <Loader2 size={16} className="animate-spin" /> : <Play size={16} />}</Tile>}
            label={starting ? "Starting preview…" : "Preview"}
            sub="Start the dev server for this project."
            disabled={starting}
            onClick={pick(() => void runPreview(preview.projectId, preview.readyTimeoutSeconds))}
          />,
        );
      }
    }

    // The Intent Wizard needs the Shipwright plugins: not offered in Standalone.
    const guided = standalone ? [] : [
      <Heading key="head">Start something</Heading>,
      <Entry key="guided" testId="create-menu-guided" lead={<Tile bg="#CCFBF1" fg="#0F766E"><Sparkles size={16} /></Tile>} label="Guided — Intent Wizard" trail="recommended" onClick={pick(() => navigate(GUIDED_WIZARD_ROUTE))} />,
    ];

    let main: ReactNode[];
    if (props.scope === "all") {
      main = props.projects.length === 0
        ? [<Note key="none">No projects yet</Note>]
        : [
            <Heading key="head">New in…</Heading>,
            ...props.projects.map((p) => (
              <Entry key={p.id} testId={`create-menu-cascade-project-${p.id}`} lead={<ProjectDot project={p} />} label={p.name} more onClick={() => setView({ kind: "project", project: p })} />
            )),
          ];
    } else {
      const { actions, onSelect } = props;
      main = actions.map((a) => <ActionEntry key={a.id} action={a} testId={`create-menu-item-${a.id}`} onClick={pickDialog(() => onSelect(a))} />);
    }

    // As on the desktop: Standalone without any action has no "New" menu at all.
    const noMenu = props.scope === "project" && standalone && props.actions.length === 0;
    const register = noMenu ? [] : [
      <Entry key="register" testId="create-menu-register-manually" lead={<Tile><FolderPlus size={16} /></Tile>} label="Register a project manually…" onClick={pick(() => navigate(REGISTER_MANUALLY_ROUTE))} />,
    ];

    // Separators only between groups that hold something.
    return [lead, guided, main, register]
      .filter((group) => group.length > 0)
      .map((group, i) => (
        <div key={group === main ? "main" : group === lead ? "lead" : group === guided ? "guided" : "register"} className="flex flex-col">
          {i > 0 && <Separator />}
          {group}
        </div>
      ));
  };

  const content = () => {
    if (props.scope !== "all" || view.kind === "home") return home();
    const { projects, onSelect } = props;
    if (view.kind === "plain") {
      return (
        <>
          {back("Plain session in…")}
          <div className="flex flex-col">
            {projects.map((p) => (
              <ProjectActionsLoader key={p.id} projectId={p.id} filter={(a) => a.id === "new-plain"} hideWhenEmpty>
                {(actions) => (
                  <Entry testId={`plain-cascade-project-${p.id}`} lead={<ProjectDot project={p} />} label={p.name} onClick={pickDialog(() => onSelect(actions[0], p.id))} />
                )}
              </ProjectActionsLoader>
            ))}
            <Note className="hidden only:block">No project offers a plain session</Note>
          </div>
        </>
      );
    }
    const { project } = view;
    return (
      <>
        {back(project.name)}
        <ProjectActionsLoader projectId={project.id} filter={(a) => a.id !== "new-plain"} emptyLabel="No actions configured">
          {(actions) =>
            actions.map((a) => (
              <ActionEntry key={a.id} action={a} testId={`create-menu-cascade-action-${project.id}-${a.id}`} onClick={pickDialog(() => onSelect(a, project.id))} />
            ))
          }
        </ProjectActionsLoader>
      </>
    );
  };

  return (
    <div className="inline-flex" data-testid={all ? "create-menu-cascade" : "create-menu-split-button"}>
      <button
        type="button"
        className="btn-primary btn-primary--icon-only"
        data-testid={all ? "create-menu-cascade-trigger" : "create-menu-caret"}
        aria-label={all ? "New — choose a project" : "Create"}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-busy={starting || props.isLoading ? true : undefined}
        disabled={props.isLoading}
        onClick={() => toggle(true)}
      >
        {props.isLoading || starting ? <Loader2 size={22} className="animate-spin" /> : <Plus size={22} />}
      </button>
      <Sheet open={open} onOpenChange={toggle} onCloseAutoFocus={handoff.onCloseAutoFocus} title="Create" initialDetent="full" testId={all ? "create-menu-cascade-content" : "create-menu-dropdown"}>
        <div className="sw-actions">{content()}</div>
      </Sheet>
    </div>
  );
}
