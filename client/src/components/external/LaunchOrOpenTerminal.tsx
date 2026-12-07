/*
 * LaunchOrOpenTerminal — TerminalLaunchButton, except while an assistant-started
 * session runs: that one is opened, never launched into (FR-01.82).
 */
import type { ComponentProps } from "react";

import { workSessionRunning } from "../../lib/workSession";
import { OpenTerminalButton } from "./OpenTerminalButton";
import { TerminalLaunchButton } from "./TerminalLaunchButton";

export function LaunchOrOpenTerminal(props: ComponentProps<typeof TerminalLaunchButton>) {
  if (workSessionRunning(props.task)) return <OpenTerminalButton taskId={props.task.taskId} compact={props.variant === "compact"} />;
  return <TerminalLaunchButton {...props} />;
}
