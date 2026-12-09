/** The Inbox body while the app cannot reach its server: one calm line, no loading, no counts (FR-01.38, unit pwa). */
export function InboxOfflineNote() {
  return (
    <p className="text-sm" style={{ color: "var(--color-text)" }} data-testid="inbox-offline-note">
      The Inbox needs a connection. It fills in again once the app is back online.
    </p>
  );
}
