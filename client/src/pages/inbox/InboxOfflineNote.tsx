/**
 * The Inbox body while the app cannot reach its server and nothing was loaded yet (FR-01.38, unit pwa): one calm
 * line in the same card the empty Inbox uses, so it reads on the photo at every size. No "Loading...", no count.
 */
export function InboxOfflineNote() {
  return (
    <div className="inbox-card inbox-empty-card flex !max-w-[600px] flex-col items-start p-6 text-left" data-testid="inbox-offline-card">
      <p className="text-sm" style={{ color: "var(--color-text)", lineHeight: 1.55 }} data-testid="inbox-offline-note">
        The Inbox needs a connection. It fills in again once the app is back online.
      </p>
    </div>
  );
}
