import { writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { assistantDefaults, chatDefaults } from "./chat-defaults.js";
import { ChatManager } from "./chat-manager.js";
import { harness } from "./chat-test-deps.js";

describe("interactive chat defaults", () => {
  it("uses the configured Claude profile and gives explicit host settings precedence", async () => {
    const h=harness();
    const env={ CLAUDE_CONFIG_DIR:h.cwd };
    writeFileSync(path.join(h.cwd,"settings.json"),JSON.stringify({model:"sonnet",permissions:{defaultMode:"auto"}}));
    const prefs=await chatDefaults({chatDefaultMode:"auto"},env);
    expect(prefs).toEqual({model:"sonnet",mode:"auto",fallback:"sonnet"});
    expect(await chatDefaults({defaultModel:"haiku",chatDefaultMode:"plan"},env)).toEqual({model:"haiku",mode:"plan",fallback:"sonnet"});
    const policy={models:["claude-sonnet-5-6"],modes:["auto","dontAsk"],defaultModel:"claude-sonnet-5-6",defaultMode:"dontAsk"};
    expect(assistantDefaults(policy,prefs)).toMatchObject({defaultMode:"auto",defaultModel:policy.defaultModel});
    expect(assistantDefaults(policy,{mode:"plan",model:"opus"})).toMatchObject({defaultMode:"dontAsk",adjusted:true,defaultModel:policy.defaultModel});
    writeFileSync(path.join(h.cwd,"settings.json"),JSON.stringify({model:"--invalid",permissions:{defaultMode:"bypassPermissions"}}));
    expect(await chatDefaults({},env)).toEqual({mode:"default",unavailable:true});
  });

  it.each([true,false])("preserves pre-send choices across remount and delayed defaults, creator %s",async creator=>{
    const h=harness();
    h.deps.isCreatorTask=()=>creator;
    h.deps.chatDefaults=async()=>({mode:"auto",model:"sonnet"});
    const mgr=new ChatManager(h.deps);
    const first=await mgr.attachWhenReady("t1",()=>undefined);
    expect(first.session.meta()).toMatchObject({model:"sonnet",mode:"auto"});
    const other=mgr.attachWhenReady("t1",()=>undefined);
    expect(await mgr.handle("t1",{type:"set_model",model:"haiku"},first.session)).toBeNull();
    expect(await mgr.handle("t1",{type:"set_mode",mode:"plan"},first.session)).toBeNull();
    first(); (await other)();
    expect(h.children).toHaveLength(0);
    h.tasks.set("t2",{...h.tasks.get("t1")!,taskId:"t2"});
    const separate=await mgr.attachWhenReady("t2",()=>undefined);
    expect(separate.session.meta()).toMatchObject({model:"sonnet",mode:"auto"});
    separate();
    const again=await mgr.attachWhenReady("t1",()=>undefined);
    expect(again.session.meta()).toMatchObject({model:"haiku",mode:"plan"});
    expect(await mgr.handle("t1",{type:"send",text:"Hello"},again.session)).toBeNull();
    const args=h.calls[0].argv;
    expect(args[args.indexOf("--model")+1]).toBe("haiku");
    expect(args[args.indexOf("--permission-mode")+1]).toBe("plan");
    again();
  });
});


it("keeps the backend's assistant preference over the global WebUI default", () => {
  const policy = { models: ["claude-sonnet-5-6", "claude-haiku-5-5"], modes: ["dontAsk", "default"],
    defaultModel: "claude-haiku-5-5", defaultMode: "dontAsk", assistantModelsVersion: 1 as const };
  expect(assistantDefaults(policy, { model: "claude-sonnet-5-6", mode: "default" })).toMatchObject({
    defaultModel: "claude-haiku-5-5", defaultMode: "default",
  });
});
