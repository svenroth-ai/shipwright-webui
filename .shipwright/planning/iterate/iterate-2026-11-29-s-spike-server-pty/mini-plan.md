# Mini-plan: WU unit S — spike (server PTY, WebSocket attach, menu keys, guard, env, CLI cold start)

## Goal
Answer brief section 8 (campaign assistant-sessions) with real runs on the operator's Windows machine before LW 4C
and WU 4A1 are built, and name the smallest plan change for every disproved or partial assumption.

## Approach
1. Probe harness `scripts/spike-server-pty.mts`: boots the repo's real terminal stack (PtyManager, node-pty spawn
   with buildSpawnEnv, createTerminalRoutes WS upgrade) on temp port 3971 with an in-memory task-store stub, and
   types the shipped `new-plain` command template into the PTY server-side. A `ws` client
   (`scripts/spike-ws-attach.mts`) attaches without a browser.
2. Live `claude` probes (haiku, scratch folder, temp `--settings`) for AskUserQuestion keys, dontAsk behaviour,
   skill-first prompts, a PreToolUse guard (top level, Task subagent, settings.local.json disableAllHooks), and env
   scoping per shell (pwsh, cmd, Git Bash) through a SessionStart env-dump hook.
3. `scripts/spike-cli-cold-start.mts`: times the WebUI's Leadwright transport (check-setup.ts --stdin --json) and
   checks for a visible console window from a detached (console-less) parent, with and without windowsHide.
4. Write `.shipwright/planning/campaigns/assistant-sessions/spike-findings.md` (verdict, commands, raw excerpts,
   plan-change table); ADR as an F3 decision drop.

## Constraints
No production code path changes; probes are not wired into anything shipped; every process started is stopped and
verified by a process listing; no global settings touched; operator WebUI on 3847 untouched.

## Alternative approach considered
Run the full WebUI server from the worktree with a temp data dir instead of a harness around the real terminal
modules — rejected because the full server starts watchers/reapers that read the operator's ~/.claude state; the
harness exercises the same terminal code without them.

## Tests
None added: a spike ships no behaviour. Verification = the recorded live observations plus a diff check that only
scripts/spike-*, the findings document and run records changed; existing server suite must stay green.
