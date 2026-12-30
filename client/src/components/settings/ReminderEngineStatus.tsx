/*
 * ReminderEngineStatus — the one place that says reminders are not set up on
 * this machine (a standalone WebUI without the Shipwright plugins). Deliberately
 * quiet: muted text inside the Settings card, never a banner, never in the
 * Inbox. Renders nothing while reminders work (or fail for real — the Inbox
 * names a real failure). "Check again" re-asks the server after an install.
 */
import { useState } from "react";

import { useRemindersDue, useRemindersRecheck } from "../../hooks/useReminders";
import { remindersNotSetUp } from "../../lib/remindersApi";

export function ReminderEngineStatus() {
  const q = useRemindersDue();
  const recheck = useRemindersRecheck();
  const [checking, setChecking] = useState(false);
  if (!remindersNotSetUp(q.data?.projects, q.isError)) return null;
  const repair = q.data?.projects.find((p) => typeof p.repairCommand === "string")?.repairCommand;
  return (
    <p data-testid="reminder-engine-not-installed" style={{ margin: 0, fontSize: "13px", color: "var(--color-muted)" }}>
      Reminders aren&rsquo;t set up on this machine. They come with the Shipwright plugins
      {repair ? (
        <>
          {" "}(install them with <code>{repair}</code>)
        </>
      ) : null}
      .{" "}
      <button
        type="button"
        onClick={() => {
          setChecking(true);
          void recheck().finally(() => setChecking(false));
        }}
        disabled={checking}
        data-testid="reminder-engine-recheck"
        style={{ background: "none", border: "none", padding: 0, color: "inherit", textDecoration: "underline", cursor: "pointer", font: "inherit" }}
      >
        Check again
      </button>
    </p>
  );
}
