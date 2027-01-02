/*
 * useStopPending - Stop was pressed on a 2.0 step: the button says so at once, until the step no longer runs or the
 * chat says why nothing was stopped, and the page follows the change (hooks/useSwFollow.ts). A 1.0 chat: nothing.
 */
import { useContext, useEffect, useState } from "react";
import { QueryClientContext } from "@tanstack/react-query";

import { followSwChange } from "../../hooks/useSwFollow";

export function useStopPending(taskId: string, isSw: boolean, running: boolean, problem: unknown): { on: boolean; press: () => void } {
  const [on, setOn] = useState(false);
  // Read from the context: a 1.0 chat can stand without a query client.
  const queryClient = useContext(QueryClientContext);
  useEffect(() => { if (!running) setOn(false); }, [running]);
  // Only a problem said after the press ends it: this runs when the problem changes, not on the press.
  useEffect(() => { if (problem) setOn(false); }, [problem]);
  const press = () => {
    if (!isSw) return;
    setOn(true);
    if (queryClient) followSwChange(queryClient, taskId);
  };
  return { on, press };
}
