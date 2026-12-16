/*
 * The title-bar actions of the Ship's Log: New and Open board. On a phone both
 * are icon buttons and New opens a bottom sheet with the same two entries as the
 * desktop menu (FR-01.38); everywhere else the menu stays.
 */

import { useState } from "react";
import { useNavigate } from "react-router-dom";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { ChevronDown, FolderPlus, LayoutGrid, Plus, Sparkles } from "lucide-react";

import { useStandaloneView } from "../../lib/standaloneView";
import { Sheet } from "../common/Sheet";
import {
  GUIDED_WIZARD_ROUTE,
  GuidedWizardSection,
  REGISTER_MANUALLY_ROUTE,
  RegisterManuallyMenuItem,
} from "../external/CreateMenuIntentItems";
import { SURFACE_CLS } from "../external/ProjectCreateCascade";
import { menuLayer } from "../../lib/menuLayer";

const NEW_LABEL = "New — start something";

function PhoneNewMenu() {
  const navigate = useNavigate();
  const standalone = useStandaloneView();
  const [open, setOpen] = useState(false);
  const go = (to: string) => {
    setOpen(false);
    navigate(to);
  };
  return (
    <>
      <button
        type="button"
        data-testid="shipslog-create-trigger"
        aria-label={NEW_LABEL}
        aria-haspopup="dialog"
        className="btn-primary btn-primary--icon-only"
        onClick={() => setOpen(true)}
      >
        <Plus size={20} aria-hidden="true" />
      </button>
      <Sheet open={open} onOpenChange={setOpen} title={NEW_LABEL} testId="shipslog-create-content">
        <div className="sw-actions">
          {!standalone && (
            <button type="button" className="sw-action" data-testid="create-menu-guided" onClick={() => go(GUIDED_WIZARD_ROUTE)}>
              <span className="sw-action-icon" aria-hidden="true">
                <Sparkles size={20} />
              </span>
              <span className="sw-action-label">Guided — Intent Wizard</span>
              <span className="sl-action-note">recommended</span>
            </button>
          )}
          <button
            type="button"
            className="sw-action"
            data-testid="create-menu-register-manually"
            onClick={() => go(REGISTER_MANUALLY_ROUTE)}
          >
            <span className="sw-action-icon" aria-hidden="true">
              <FolderPlus size={20} />
            </span>
            <span className="sw-action-label">Register a project manually…</span>
          </button>
        </div>
        <div className="sw-sheet-cancel">
          <button type="button" className="btn-outline" onClick={() => setOpen(false)}>
            Cancel
          </button>
        </div>
      </Sheet>
    </>
  );
}

function NewMenu() {
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>
        <button type="button" data-testid="shipslog-create-trigger" aria-label={NEW_LABEL} className="btn-primary sl-head-create shadow-sm">
          <Plus size={16} aria-hidden="true" /><span>New</span><ChevronDown size={12} aria-hidden="true" />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal container={menuLayer()}>
        <DropdownMenu.Content
          align="end"
          sideOffset={6}
          data-testid="shipslog-create-content"
          className={`${SURFACE_CLS} min-w-[240px]`}
        >
          <GuidedWizardSection neutralIcon />
          <RegisterManuallyMenuItem />
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

export function ShipsLogHeadActions({ compact, onOpenBoard }: { compact: boolean; onOpenBoard: () => void }) {
  return (
    <>
      {compact ? <PhoneNewMenu /> : <NewMenu />}
      <button
        type="button"
        data-testid="ships-log-open-board"
        onClick={onOpenBoard}
        className="sl-head-btn chrome-dark-controls"
        aria-label="Open board"
      >
        <LayoutGrid size={compact ? 20 : 16} aria-hidden="true" />
        {!compact && <span>Open board</span>}
      </button>
    </>
  );
}
