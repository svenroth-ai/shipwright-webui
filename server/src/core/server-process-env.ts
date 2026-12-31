/*
 * server-process-env.ts — imported first by index.ts, before any child is started. Windows looks up a bare program name
 * in the child's working folder first unless this variable is set in the process that starts it, and the server starts
 * `git` and others with a project folder as working folder. Every child inherits it.
 */
import { NO_CWD_LOOKUP } from "./sw-python.js";

// Said so that the user's own terminal gets the variable only if it had it already (terminal/spawn-env.ts).
if (process.env.NoDefaultCurrentDirectoryInExePath === undefined) process.env.SHIPWRIGHT_ADDED_NO_CWD_LOOKUP = "1";
Object.assign(process.env, NO_CWD_LOOKUP);
