/*
 * useStopPending - Stop was pressed on a 2.0 step: the button says so at once, and the page follows the change
 * (hooks/useSwFollow.ts). It ends when the step no longer runs, when the chat says why nothing was stopped, when a
 * read newly shows no run active, or when the chat reconnects (the answer may be lost). A 1.0 chat: nothing.
 */
import { useContext, useEffect, useState } from "react";
import { QueryClientContext } from "@tanstack/react-query";

import { followSwChange } from "../../hooks/useSwFollow";

export function useStopPending(taskId: string, isSw: boolean, running: boolean, problem: unknown, connected: boolean, idle: boolean | undefined): { on: boolean; press: () => void } {
  const [on, setOn] = useState(false);
  // Read from the context: a 1.0 chat can stand without a query client.
  const queryClient = useContext(QueryClientContext);
  useEffect(() => { if (!running) setOn(false); }, [running]);
  // Only a problem said after the press ends it: this runs when the problem changes, not on the press.
  useEffect(() => { if (problem) setOn(false); }, [problem]);
  // The same for these two: only their change ends it, not what already held at the press.
  useEffect(() => { if (connected) setOn(false); }, [connected]);
  useEffect(() => { if (idle) setOn(false); }, [idle]);
  const press = () => {
    if (!isSw) return;
    setOn(true);
    if (queryClient) followSwChange(queryClient, taskId);
  };
  return { on, press };
}
