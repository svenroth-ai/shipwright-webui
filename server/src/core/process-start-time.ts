/*
 * process-start-time.ts — when a process started, as an opaque string (FR-01.86): together with the pid it tells a process from
 * a later one that got the same pid. Null when there is no such process or the system does not say. Read-only.
 */
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";

function output(file: string, args: string[]): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(file, args, { timeout: 15_000, windowsHide: true }, (err, stdout) => resolve(err ? null : stdout.trim() || null));
  });
}

export async function processStartTime(pid: number): Promise<string | null> {
  if (!Number.isInteger(pid) || pid <= 0) return null;
  if (process.platform === "win32") {
    return output("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", `$p = Get-Process -Id ${pid} -ErrorAction SilentlyContinue; if ($p) { $p.StartTime.ToFileTimeUtc() }`]);
  }
  if (process.platform === "linux") {
    try {
      const stat = await readFile(`/proc/${pid}/stat`, "utf8");
      return stat.slice(stat.lastIndexOf(")") + 2).split(" ")[19] ?? null; // field 22, `starttime`
    } catch {
      return null;
    }
  }
  return output("ps", ["-p", String(pid), "-o", "lstart="]);
}
