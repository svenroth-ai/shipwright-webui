/*
 * useLaunchTimeoutNotice - a launch handed to the terminal that was never typed (the terminal did not become ready in time; FR-01.86,
 * unit 4, R-18) must not vanish silently. When the coordinator cancels the pending launch with the reason `timeout`, the header's CTA
 * (Launch or Resume, whichever is mounted) shows a line through its own error channel.
 */
import { useEffect } from "react";

import { useLaunchCoordinator } from "../contexts/LaunchCoordinatorContext";

export const LAUNCH_TIMEOUT_TEXT = "The terminal did not open in time. Press Launch or Resume again.";

export function useLaunchTimeoutNotice(onError: (text: string | null) => void): void {
  const { lastCancelReason } = useLaunchCoordinator();
  useEffect(() => {
    if (lastCancelReason === "timeout") onError(LAUNCH_TIMEOUT_TEXT);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fires on the reason only
  }, [lastCancelReason]);
}
