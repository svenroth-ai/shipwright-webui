/*
 * Settings card — "Install as app" (FR-01.38, unit pwa). Only offered where installing is possible and the app is
 * not already running installed: a button (the browser's prompt works once; the card goes until the browser offers it again) where the browser has an install prompt, the Home Screen steps on an
 * iPhone or iPad.
 */
import { InstallSteps } from "../common/InstallSteps";
import { promptInstall, useInstallMode } from "../../lib/installApp";

export function InstallAppCard() {
  const mode = useInstallMode();
  if (mode !== "prompt" && mode !== "steps") return null;
  return (
    <section
      className="settings-card flex flex-col gap-2"
      style={{
        background: "var(--color-surface)",
        border: "1px solid var(--color-border)",
        borderRadius: "var(--radius-md, 12px)",
        padding: "20px",
      }}
      data-testid="install-app-card"
    >
      <h2 className="font-semibold" style={{ fontSize: "15px", color: "var(--color-text)", margin: 0 }}>Install as app</h2>
      <div className="settings-surface settings-surface--plain install-card-body">
        <p className="settings-intro text-sm text-[var(--color-muted)]">
          {mode === "steps"
            ? "Add Shipwright to your Home Screen. It then opens full screen, like a native app."
            : "Install Shipwright on this device. It then opens in its own window, like a native app."}
        </p>
        {mode === "steps" ? (
          <InstallSteps />
        ) : (
          <button type="button" className="btn-primary install-card-button" data-testid="install-app-button" onClick={() => void promptInstall()}>
            Install app
          </button>
        )}
      </div>
    </section>
  );
}
