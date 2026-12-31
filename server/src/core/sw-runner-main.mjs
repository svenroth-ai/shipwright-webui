/*
 * sw-runner-main.mjs — the two detached processes of a run (core/sw-runner.ts).
 * Plain JavaScript so that `node` runs the same file from src and dist.
 *
 *   node sw-runner-main.mjs launch <folder> <cwd> <command> <args...>
 *       starts `run` detached and exits, so that a tree kill of the server cannot reach it.
 *   node sw-runner-main.mjs run <folder> <cwd> <command> <args...>
 *       runs the command, keeps its output (owner-only, emptied past 256 KB) and writes exit.json.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const LOG_MAX_BYTES = 256 * 1024;
const [mode, ...rest] = process.argv.slice(2);

if (mode === "launch") {
  const self = fileURLToPath(import.meta.url);
  spawn(process.execPath, [self, "run", ...rest], { detached: true, stdio: "ignore", windowsHide: true }).unref();
} else if (mode === "run") {
  const [folder, cwd, command, ...args] = rest;
  const file = path.join(folder, "output.log");
  const log = fs.openSync(file, "a", 0o600);
  // The command appends on its own handle; after the file is emptied it goes on at the new end.
  setInterval(() => {
    try {
      if (fs.statSync(file).size > LOG_MAX_BYTES) {
        fs.truncateSync(file, 0);
        try {
          fs.writeFileSync(path.join(folder, "emptied"), "", { mode: 0o600 }); // the reader says earlier lines are gone
        } catch {
          // no marker: the log is emptied all the same
        }
      }
    } catch {
      // the next round
    }
  }, 1000).unref();
  const end = (result) =>
    fs.writeFileSync(path.join(folder, "exit.json"), JSON.stringify({ ...result, endedAt: new Date().toISOString() }), { mode: 0o600 });
  // Only an absolute program: Windows would look for a bare name in the working copy before PATH (sw-python.ts).
  if (!path.isAbsolute(command)) end({ code: null, error: `not an absolute program path: ${command}` });
  else {
    const child = spawn(command, args, { cwd, stdio: ["ignore", log, log], windowsHide: true });
    child.on("error", (error) => end({ code: null, error: error.message }));
    child.on("exit", (code) => end({ code }));
  }
}
