/*
 * useHeaderAlert — the one alert under the task header. An error of Launch or
 * Resume is stale once the task changes state; a refused "Stop run" stays until
 * the next Stop or Resume, because the run it was refused for goes on or ends.
 */
import { useCallback, useEffect, useState } from "react";

export function useHeaderAlert(taskId: string, taskState: string) {
  const [ctaError, setCtaError] = useState<string | null>(null);
  const [stopError, setStopError] = useState<{ taskId: string; text: string } | null>(null);

  // Clear stale ctaError on CTA-mode flip (guarded so initial mount is a no-op).
  useEffect(() => {
    setCtaError((prev) => (prev === null ? prev : null));
  }, [taskState]);

  const onCtaError = useCallback((error: string | null) => {
    setStopError(null);
    setCtaError(error);
  }, []);
  const onStopError = useCallback(
    (error: string | null) => {
      setCtaError(null);
      setStopError(error === null ? null : { taskId, text: error });
    },
    [taskId],
  );

  return { alert: ctaError ?? (stopError?.taskId === taskId ? stopError.text : null), onCtaError, onStopError };
}
