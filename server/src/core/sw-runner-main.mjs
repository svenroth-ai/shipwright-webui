/*
 * sw-runner-main.mjs — the two detached processes of a run (core/sw-runner.ts).
 * Plain JavaScript so that `node` runs the same file from src and dist.
 *
 *   node sw-runner-main.mjs launch <folder> <cwd> <command> <args...>
 *       starts `run` detached and exits, so that a tree kill of the server cannot reach it.
 *   node sw-runner-main.mjs run <folder> <cwd> <command> <args...>
 *       runs the command, keeps its output (owner-only, emptied past 256 KB) and writes exit.json.
 *       `sw loop` that ends with exit code 6 (Shipwright's own code changed): an autonomous change is started again,
 *       at most 8 times in a row, after that its last report stands as the run's stop; a guided one hands back after
 *       its step, as with exit code 4.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const LOG_MAX_BYTES = 256 * 1024;
const RESTART_EXIT = 6; // sw-runner.ts SW_RESTART_EXIT
const MAX_RESTARTS = 8;
const STEP_DONE_EXIT = 4;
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
    // Only a loop: nothing else says that it must be started again.
    const isLoop = args[0] === "-m" && args[1] === "sw" && args[2] === "loop";
    const autonomous = process.env.SHIPWRIGHT_SW_LOOP_MODE === "autonomous"; // sw-runner.ts
    delete process.env.SHIPWRIGHT_SW_LOOP_MODE;
    let restarts = 0;
    const start = () => {
      const child = spawn(command, args, { cwd, stdio: ["ignore", log, log], windowsHide: true });
      child.on("error", (error) => end({ code: null, error: error.message }));
      child.on("exit", (code) => {
        if (code !== RESTART_EXIT || !isLoop) end({ code });
        else if (!autonomous) end({ code: STEP_DONE_EXIT });
        else if (restarts < MAX_RESTARTS) {
          restarts += 1;
          start();
        } else end({ code });
      });
    };
    start();
  }
}
