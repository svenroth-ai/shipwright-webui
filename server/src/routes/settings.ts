import { Hono } from "hono";
import type { GlobalSettings } from "../types/settings.js";
import { migrateLegacyRuntimeDefault, usableCodexModel, withoutRetiredSettings } from "../core/settings-reader.js";
import { isValidCodextenderPort } from "../core/codextender-proxy-probe.js";
import { chatDefaultModelSaved, chatRemoteSettingSaved, endAllChats } from "../chat/chat-registry.js";
import { noteTaskViewSetting } from "../chat/task-view.js";
import { createTaskStatesRoutes } from "./task-states.js";

export interface SettingsDeps {
  readFile: (path: string, encoding: string) => Promise<string>;
  writeFile: (path: string, data: string) => Promise<void>;
  existsSync: (path: string) => boolean;
  mkdirSync: (path: string, opts?: { recursive: boolean }) => void;
  // Optional: cross-process file lock + file-exists guard. Serializes
  // the PUT read-merge-write cycle so two concurrent settings saves
  // can't lose fields. Omitted in unit tests.
  lock?: (path: string) => Promise<() => Promise<void>>;
  ensureFile?: (path: string) => void;
}

const DEFAULT_SETTINGS: GlobalSettings = {
  port: 3847,
  maxConcurrent: 3,
  heartbeatIntervalMs: 30000,
  runtimeDefault: "claude",
};

/** E-12: the modes a chat may start in without a choice; a mode that skips every permission check is never one of them. */
const CHAT_DEFAULT_MODES: readonly unknown[] = ["default", "acceptEdits", "auto", "plan"];

export function createSettingsRoutes(
  settingsPath: string,
  deps: SettingsDeps
): Hono {
  const app = new Hono();

  app.get("/api/settings", async (c) => {
    if (!deps.existsSync(settingsPath)) {
      return c.json({ data: DEFAULT_SETTINGS });
    }
    try {
      const content = await deps.readFile(settingsPath, "utf-8");
      return c.json({
        data: {
          ...DEFAULT_SETTINGS,
          ...withoutRetiredSettings(migrateLegacyRuntimeDefault(JSON.parse(content))),
        },
      });
    } catch {
      return c.json({ data: DEFAULT_SETTINGS });
    }
  });

  app.put("/api/settings", async (c) => {
    const body = await c.req.json();
    // `codextenderPort` is interpolated into an outbound proxy URL
    // (`core/codextender-proxy-probe.ts`) — an unvalidated value could
    // redirect that request via URL userinfo-authority confusion (e.g.
    // `"4000@attacker.example"`). Reject before it ever reaches disk
    // (PR-review BLOCK, iterate-2026-09-23 fifth round); the probes
    // themselves also re-validate as defense-in-depth against a value
    // that reached settings.json some other way.
    if ("codextenderPort" in body && !isValidCodextenderPort(body.codextenderPort)) {
      return c.json(
        { error: "invalid_codextender_port", detail: "codextenderPort must be an integer from 1 to 65535." },
        400,
      );
    }
    if ("taskView" in body && body.taskView !== "terminal" && body.taskView !== "chat") {
      return c.json({ error: "invalid_task_view", detail: 'taskView must be "terminal" or "chat".' }, 400);
    }
    if ("defaultLearningModel" in body && (typeof body.defaultLearningModel !== "string" ||
        (body.defaultLearningModel !== "" && !/^claude-(?:sonnet|opus|haiku)-[0-9]{1,2}-[0-9]{1,2}$/.test(body.defaultLearningModel)))) {
      return c.json({ error: "invalid_learning_model", detail: "Choose a valid learning model or use the assistant's model." }, 400);
    }
    if ("codexDefaultModel" in body && body.codexDefaultModel !== "" && !usableCodexModel(body.codexDefaultModel)) {
      return c.json({ error: "invalid_codex_default_model", detail: "codexDefaultModel must be a Codex model slug, or empty for Codex's own." }, 400);
    }
    if ("chatDefaultMode" in body && !CHAT_DEFAULT_MODES.includes(body.chatDefaultMode)) {
      return c.json({ error: "invalid_chat_default_mode", detail: 'chatDefaultMode must be "default", "acceptEdits", "auto" or "plan".' }, 400);
    }
    if ("chatRemoteControl" in body && typeof body.chatRemoteControl !== "boolean") {
      return c.json({ error: "invalid_chat_remote_control", detail: "chatRemoteControl must be true or false." }, 400);
    }
    const dir = settingsPath.substring(0, settingsPath.lastIndexOf("/"));
    if (dir && !deps.existsSync(dir)) {
      deps.mkdirSync(dir, { recursive: true });
    }
    // Ensure the file exists BEFORE acquiring the lock — proper-lockfile
    // calls lstat on the target path and fails if it's missing. The
    // first PUT against a fresh install has no settings.json yet.
    if (deps.ensureFile) deps.ensureFile(settingsPath);

    // Read-merge-write must happen inside the lock; otherwise two
    // concurrent PUTs would both read the same baseline and the second
    // writer would silently drop the first writer's fields.
    const rmw = async (): Promise<GlobalSettings> => {
      let existing = { ...DEFAULT_SETTINGS };
      if (deps.existsSync(settingsPath)) {
        try {
          const content = await deps.readFile(settingsPath, "utf-8");
          if (content.trim()) {
            existing = {
              ...existing,
              ...withoutRetiredSettings(migrateLegacyRuntimeDefault(JSON.parse(content))),
            };
          }
        } catch {
          // Malformed or empty — fall back to defaults.
        }
      }
      const merged = { ...existing, ...withoutRetiredSettings(body) };
      await deps.writeFile(settingsPath, JSON.stringify(merged, null, 2));
      // Inside the save's lock and after the write, so two saves reach the chat store in the order they reached the file (R-2).
      // Only when the persisted value really changed: a repeated save must not clear any chat's own choice.
      if ("chatRemoteControl" in body && (existing.chatRemoteControl === true) !== (merged.chatRemoteControl === true)) chatRemoteSettingSaved(merged.chatRemoteControl === true);
      if (existing.defaultModel !== merged.defaultModel) chatDefaultModelSaved();
      return merged;
    };

    let merged: GlobalSettings;
    if (deps.lock) {
      const release = await deps.lock(settingsPath);
      try {
        merged = await rmw();
      } finally {
        await release();
      }
    } else {
      merged = await rmw();
    }
    if ("taskView" in body && body.taskView !== "chat") endAllChats("stopped"); // FR-01.86: no chat outlives the switch
    if ("taskView" in body) noteTaskViewSetting(merged.taskView); // the pty create gate reads it synchronously
    return c.json({ data: merged });
  });

  app.route("/", createTaskStatesRoutes());

  return app;
}
