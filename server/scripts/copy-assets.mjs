// Copy runtime non-TS assets into dist/ after `tsc`.
// tsc emits only .js — it does NOT copy JSON/config the server reads
// at runtime. Without this, `node dist/index.js` ENOENTs on
// dist/config/default-actions.json (project-actions-loader).
// src/test/fixtures + src/terminal/fixtures are test-only — NOT copied.
import { cpSync } from "node:fs";
cpSync("src/config", "dist/config", { recursive: true });
console.log("[build] copied src/config -> dist/config");
// src/vendor/leadwright/claim-record-lock-contract.json — read at runtime
// via fs.readFileSync (core/claim-record-lock.ts), not a TS import, so tsc
// never sees it as an input either.
cpSync("src/vendor", "dist/vendor", { recursive: true });
console.log("[build] copied src/vendor -> dist/vendor");
// The detached processes of a Shipwright 2.0 run; spawned by path (core/sw-runner.ts).
cpSync("src/core/sw-runner-main.mjs", "dist/core/sw-runner-main.mjs");
console.log("[build] copied src/core/sw-runner-main.mjs");
// The turn port's runner program; `sw loop` starts it by path (core/sw-turn-grants.ts).
cpSync("src/chat/turn-runner-main.mjs", "dist/chat/turn-runner-main.mjs");
console.log("[build] copied src/chat/turn-runner-main.mjs");
cpSync("src/chat/turn-guard.py", "dist/chat/turn-guard.py");
console.log("[build] copied src/chat/turn-guard.py");
cpSync("src/core/dictation-worker.py", "dist/core/dictation-worker.py");
