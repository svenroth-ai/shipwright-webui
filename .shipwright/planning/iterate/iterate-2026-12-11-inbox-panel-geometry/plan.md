Goal: Make both Inbox panel-level checks independent of list scroll without changing the app or reducing coverage.
Reason: The assertions mix the fixed panel top with a list rectangle displaced by browser scrolling; reconstruct the unscrolled list top from a single DOM sample rather than resetting user scroll or adding retries.
Reference: FR-01.38, Inbox panel alignment and Escape focus restoration; client/e2e/flows/118-inbox-devices.spec.ts
