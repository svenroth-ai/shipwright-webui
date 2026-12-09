/*
 * InstallSteps — the three steps that put the app on an iPhone or iPad Home Screen (FR-01.38, unit pwa).
 * Shown in the sheet opened from More and inside the Settings card.
 */
import { Check, Plus, Share } from "lucide-react";

const STEPS = [
  { icon: Share, title: "Open the Share menu", text: "In Safari, tap the Share button in the toolbar." },
  { icon: Plus, title: "Choose Add to Home Screen", text: "Scroll the list of actions if you do not see it at first." },
  { icon: Check, title: "Tap Add", text: "Shipwright now opens full screen, like a native app." },
] as const;

export function InstallSteps() {
  return (
    <ol className="install-steps" data-testid="install-steps">
      {STEPS.map(({ icon: Icon, title, text }, i) => (
        <li key={title} className="install-step">
          <span className="install-step-icon">
            <Icon size={20} aria-hidden="true" />
          </span>
          <span className="install-step-text">
            <span className="install-step-title">{`${i + 1}. ${title}`}</span>
            <span className="install-step-meta">{text}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}
