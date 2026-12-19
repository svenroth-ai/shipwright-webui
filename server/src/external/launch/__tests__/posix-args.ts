/*
 * Test helper: the arguments of a posix launch command as qPosix quotes them (single quotes, `'\''` for a quote).
 * `lastPositionalOfPosix` is the one positional prompt after the flags, or undefined when there is none (E-5).
 */
export function posixArgs(command: string): string[] {
  const args: string[] = [];
  let cur = "";
  let inArg = false;
  let quoted = false;
  for (let i = 0; i < command.length; i++) {
    const ch = command[i]!;
    if (quoted) {
      if (ch === "'") quoted = false;
      else cur += ch;
    } else if (ch === "'") {
      quoted = true;
      inArg = true;
    } else if (ch === "\\" && command[i + 1] === "'") {
      cur += "'";
      inArg = true;
      i++;
    } else if (ch === " " || ch === "\n") {
      if (inArg) args.push(cur);
      cur = "";
      inArg = false;
    } else {
      cur += ch;
      inArg = true;
    }
  }
  if (inArg) args.push(cur);
  return args;
}

const FLAGS_WITH_VALUE = new Set(["--session-id", "--add-dir", "--resume", "--name", "--plugin-dir", "--fork-session", "--tools", "--permission-mode"]);

export function lastPositionalOfPosix(command: string): string | undefined {
  const args = posixArgs(command);
  const at = args.indexOf("claude");
  const rest = at >= 0 ? args.slice(at + 1) : args;
  let positional: string | undefined;
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i]!;
    if (a === "--fork-session") continue;
    if (FLAGS_WITH_VALUE.has(a)) i++;
    else if (!a.startsWith("--")) positional = a;
  }
  return positional;
}
