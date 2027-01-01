import { chooseMenu } from "../helpers/chooseMenu";
import { expect,test } from "@playwright/test";
import { mkdirSync,writeFileSync } from "node:fs";
import path from "node:path";
import { guardedLeadsRoot,removeLeadsPath } from "../helpers/leads-home-guard";
import { LEADWRIGHT_STATE_FILE,leadwrightStateJson } from "../helpers/leadwright-state";

const root=guardedLeadsRoot();
const id="114560b1-32ab-4281-a921-123456789abc";
const at="2026-12-28T08:00:00Z";
const contextId="214560b1-32ab-4281-a921-123456789abc";
const sizes=[[320,740],[390,844],[820,1180],[1180,820],[1440,900]] as const;
for(const [width,height] of sizes){
 test.describe("Assistant conversation at "+width,{tag:["@FR-01.86","@FR-01.87","@FR-01.88"]},()=>{
  test.use({viewport:{width,height}});
  test.beforeEach(()=>{
   removeLeadsPath(root);
   mkdirSync(path.join(root,"designer"),{recursive:true});
   mkdirSync(path.join(root,"writer"),{recursive:true});
   writeFileSync(path.join(root,LEADWRIGHT_STATE_FILE),leadwrightStateJson({designer:{name:"UX Designer",stage:"proposes"},writer:{name:"Content Creator",stage:"proposes"}}));
  });
  test.afterEach(()=>removeLeadsPath(root));
  test("shows shared chat, context, approved result and read-only Board assignment",async({page},testInfo)=>{
   const conversation={conversationId:id,assistantId:"designer",contextId,contextRevision:1,revision:2,title:"Design the learning experience",archived:false,updatedAt:at,status:"idle"};
   const context={contextId,revision:1,name:"Studio masterclass",brief:"A synthetic product for first-time learners.",assistantIds:["designer","writer"],references:[]};
   const work={conversationId:id,requestId:"314560b1-32ab-4281-a921-123456789abc",id:"synthetic-work",owner:"designer",assignee:"writer",brief:"Prepare the corrected masterclass page. "+("This full synthetic briefing remains available in the originating conversation. ".repeat(9)),status:"closed",at,updatedAt:at,approvedOutputId:"synthetic-approved"};
   const history=[{turnId:"414560b1-32ab-4281-a921-123456789abc",text:"How should a new learner find the next step?",at,status:"completed",reply:"Keep the primary action prominent. Show a concise description and 90-minute duration."}];
   await page.route("**/api/org/assistant-chats",async route=>{
    const body=route.request().postDataJSON();
    if(body.action==="list")return route.fulfill({json:{conversations:[conversation],contexts:[context]}});
    if(body.action==="board")return route.fulfill({json:{work:[work]}});
    if(body.action==="preview")return route.fulfill({json:{outputId:work.approvedOutputId,name:"Masterclass landing page",format:"markdown",sha256:"a".repeat(64),text:"# Masterclass\n\nDuration: **90 minutes**.\n\nLearn at your own pace.\n\n## Overview\n### Content\n#### Checklist\n##### Detail\n###### Example"}});
    return route.fulfill({json:{conversation,context,contextHistory:[context],stale:false,turns:history,work:[work],targets:["writer"]}});
   });
   await page.route("**/api/org/skill-creator",route=>route.fulfill({json:{drafts:[]}}));
   await page.route("**/api/settings/dictation",route=>route.fulfill({json:{data:{settings:{enabled:true,provider:"local",model:"turbo",inputLanguage:"de",outputLanguage:"de-CH",mode:"verbatim",instructions:"",terms:[],corrections:[]},ready:true,revision:"synthetic",issue:null}}}));
   const sent:unknown[]=[];
   await page.route("**/api/org/assistant-chats/options/designer",route=>route.fulfill({json:{models:["claude-sonnet-5-6","claude-opus-5-6","claude-haiku-5-5"],modes:["default","acceptEdits","auto","plan","dontAsk"],defaultModel:"claude-sonnet-5-6",defaultMode:"auto"}}));
   const image="img-1760000000000-aabbccdd.png";
   const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAHnOcQAAAAABJRU5ErkJggg==","base64");
   await page.route("**/api/org/assistant-chats/*/paste-image",route=>route.fulfill({json:{path:image,kind:"png"}}));
   await page.route("**/api/org/assistant-chats/*/image/"+image,route=>route.fulfill({body:png,contentType:"image/png"}));
   const decisions:unknown[]=[];
   await page.routeWebSocket("**/api/org/assistant-chats/*/ws*",socket=>{
    socket.send(JSON.stringify({type:"snapshot",seq:1,meta:{taskId:id,status:"idle",model:null,mode:null,sessionId:null,unknownLines:0},items:[{kind:"user",id:"user",text:history[0].text,ts:Date.parse(at)},{kind:"assistant_text",id:"answer",text:history[0].reply,done:true}]}));
    socket.onMessage(message=>{
      const frame=JSON.parse(String(message));
      if(frame.type==="ping")socket.send(JSON.stringify({type:"pong"}));
      if(frame.type==="permission") decisions.push(frame);
      if(frame.type==="send"){
        sent.push(frame);
        if(sent.length===1)return;
        if(sent.length===2){
          socket.send(JSON.stringify({type:"error",code:"too_many_chats",clientId:frame.clientId,message:"All chats are busy. Try again shortly."}));
          return;
        }
        socket.send(JSON.stringify({type:"item_added",seq:2,item:{kind:"user",id:frame.clientId,clientId:frame.clientId,text:frame.text,ts:Date.now()}}));
        socket.send(JSON.stringify({type:"item_added",seq:3,item:{kind:"permission",id:"req:one",toolName:"mcp__fixture__lookup",input:{topic:"Synthetic colour samples"},state:"pending"}}));
      }
    });
   });
   await page.goto("/chat");
   await expect(page.getByRole("heading",{name:"Chats"})).toBeVisible();
   await expect(page.getByRole("button",{name:/Design the learning experience/})).toBeVisible();
   await page.screenshot({path:testInfo.outputPath("chats.png"),fullPage:true});
   await page.getByRole("radio",{name:"Assistants"}).click();
   const group=page.getByRole("button",{name:/UX Designer/});
   await expect(group).toHaveAttribute("aria-expanded","false");
   await group.click();
   await expect(group).toHaveAttribute("aria-expanded","true");
   await expect(page).toHaveURL(/\/chat$/);
   await expect(page.getByRole("button",{name:"New conversation"})).toBeVisible();
   await page.screenshot({path:testInfo.outputPath("assistant-groups.png"),fullPage:true});
   await page.getByRole("button",{name:/Design the learning experience/}).click();
   await expect(page.getByTestId("chat-pane")).toBeVisible();
   await expect(page.getByRole("button",{name:"Dictate message"})).toBeVisible();
   await expect(page.getByRole("region",{name:"Work updates"})).toContainText("Completed");
   await expect(page.getByText(/Keep the primary action prominent/)).toBeVisible();
   await expect(page.getByText("Context: Studio masterclass")).toBeVisible();
   await expect(page.getByTestId("chat-chip-mode")).toHaveAttribute("aria-label",/Auto/);
   await page.screenshot({path:testInfo.outputPath("chat.png"),fullPage:true});
   await page.getByTestId("chat-chip-model").click();
   await expect(page.getByTestId("chat-menu-model")).toBeVisible();
   await expect(page.getByTestId("chat-menu-model-item")).toHaveCount(3);
   await page.screenshot({path:testInfo.outputPath("model.png")});
   await page.getByRole("menuitem",{name:/Haiku/}).click();
   await page.getByTestId("chat-chip-mode").click();
   await expect(page.getByTestId("chat-menu-mode-item")).toHaveCount(5);
   await page.screenshot({path:testInfo.outputPath("permission.png")});
   await page.getByRole("menuitem",{name:/Plan mode/}).click();
   await page.reload();
   await expect(page.getByTestId("chat-chip-mode")).toHaveAttribute("aria-label",/Plan mode/);
   await expect(page.getByTestId("chat-chip-model")).toHaveAttribute("aria-label",/Haiku/);
   await page.getByTestId("chat-file-input").setInputFiles({name:"sample.png",mimeType:"image/png",buffer:png});
   await page.getByRole("textbox",{name:"Message UX Designer"}).fill("Review the synthetic accessibility checklist.");
   await page.getByRole("button",{name:"Send",exact:true}).click();
   await expect.poll(()=>sent.length).toBe(1);
   expect(sent[0]).toMatchObject({type:"send",images:[image],assistantOptions:{model:"claude-haiku-5-5",mode:"plan"}});
   // The first acknowledgement was lost. A reconnect and outer spaces preserve the same send.
   await page.reload();
   const input=page.getByRole("textbox",{name:"Message UX Designer"});
   await expect(input).toHaveValue("Review the synthetic accessibility checklist.");
   await expect(page.getByTestId("chat-thumb-remove")).toBeVisible();
   await input.fill(" Review the synthetic accessibility checklist.\n");
   await expect(page.getByTestId("chat-chip-model")).toBeDisabled();
   await expect(page.getByTestId("chat-chip-mode")).toBeDisabled();
   await expect(page.getByRole("button",{name:"Send",exact:true})).toBeEnabled();
   await page.screenshot({path:testInfo.outputPath("retry.png")});
   await page.getByRole("button",{name:"Send",exact:true}).click();
   await expect.poll(()=>sent.length).toBe(2);
   expect(sent[1]).toEqual(sent[0]);
   await expect(page.getByTestId("chat-problem")).toContainText("All chats are busy");
   await expect(page.getByTestId("chat-chip-model")).toBeDisabled();
   await expect(page.getByTestId("chat-chip-mode")).toBeDisabled();
   await page.screenshot({path:testInfo.outputPath("busy.png")});
   await page.getByRole("button",{name:"Send",exact:true}).click();
   await expect.poll(()=>sent.length).toBe(3);
   expect(sent[2]).toEqual(sent[0]);
   await expect(page.getByTestId("chat-permission-card")).toBeVisible();
   await page.screenshot({path:testInfo.outputPath("approval.png")});
   await page.getByTestId("chat-permission-allow").click();
   await expect.poll(()=>decisions).toEqual([{type:"permission",id:"req:one",decision:"allow"}]);
   await expect(input).toHaveValue("");
   await page.reload();
   await expect(page.getByTestId("chat-chip-model")).toHaveAttribute("aria-label",/Haiku/);
   await expect(page.getByTestId("chat-chip-mode")).toHaveAttribute("aria-label",/Plan mode/);
   await page.getByRole("button",{name:"Assign work from conversation"}).click();
   const assignment=page.getByRole("dialog",{name:"Assign work"});
   await expect(assignment.getByRole("textbox",{name:"Assignment",exact:true})).toHaveValue(history[0].text);
   await chooseMenu(assignment.getByLabel("Assign to"), "writer");
   await chooseMenu(assignment.getByLabel("Use a conversation message"), `${history[0].turnId}:reply`);
   await expect(assignment.getByRole("textbox",{name:"Assignment",exact:true})).toHaveValue(history[0].reply);
   await assignment.getByRole("textbox",{name:"Assignment",exact:true}).fill("A precise editable assignment");
   await expect(assignment.getByRole("button",{name:"Confirm assignment"})).toBeEnabled();
   await page.keyboard.press("Escape");
   await expect(assignment).not.toBeVisible();
   await page.getByRole("button",{name:"Close details"}).click();
   await page.getByRole("region",{name:"Work updates"}).getByRole("button",{name:"View approved result"}).click();
   await expect(page.getByTestId("document-markdown")).toContainText("90 minutes");
   await expect(page.getByTestId("document-markdown").getByRole("heading",{name:"Masterclass",exact:true})).toBeInViewport();
   for (const level of [1,2,3,4,5,6]) await expect(page.getByTestId("document-markdown").getByRole("heading",{level})).toHaveCSS("color","rgb(36, 35, 33)"); await expect(page.getByTestId("document-markdown").locator("p").first()).toHaveCSS("color","rgb(36, 35, 33)");
   await page.screenshot({path:testInfo.outputPath("viewer.png"),fullPage:true});
   await page.goto("/");
   if(width<640)await page.getByRole("radio",{name:/Done/}).click();
   await expect(page.getByTestId("assistant-assignment-card-synthetic-work")).toBeVisible();
   const card=page.getByTestId("assistant-assignment-card-synthetic-work"); await expect(card.getByRole("button")).toHaveCount(0); const brief=card.getByRole("link"); await expect(brief).toHaveAttribute("href","/chat/"+id); await expect(brief).toHaveText(work.brief); const bounds=await brief.evaluate(el=>({height:el.getBoundingClientRect().height,lineHeight:parseFloat(getComputedStyle(el).lineHeight),overflow:el.scrollHeight})); expect(bounds.height).toBeLessThanOrEqual(bounds.lineHeight*3+1); expect(bounds.overflow).toBeGreaterThan(bounds.height); if(width<640)await expect(page.getByRole("link",{name:"Chat",exact:true})).toBeVisible();
   await page.screenshot({path:testInfo.outputPath("board.png"),fullPage:true});
   await page.goto("/inbox");
   await expect(page.getByRole("heading",{name:/^Inbox/})).toBeVisible();
   await expect(page.getByText("Your inbox is clear")).toBeVisible();
   await page.screenshot({path:testInfo.outputPath("inbox.png"),fullPage:true});
  });
  test("reports current session tools and distinguishes a Docs failure from Artifact access", async ({page}, info) => {
    const conversation={conversationId:id,assistantId:"designer",revision:2,title:"Inspect a synthetic artifact",archived:false,updatedAt:at,status:"idle"};
    await page.route("**/api/org/assistant-chats", route=>{
      const body=route.request().postDataJSON();
      return route.fulfill({json:body.action==="list" ? {conversations:[conversation],contexts:[]} :
        {conversation,stale:false,turns:[],work:[],targets:[]}});
    });
    await page.route("**/api/org/skill-creator",route=>route.fulfill({json:{drafts:[]}}));
    await page.route("**/api/org/assistant-chats/options/designer",route=>route.fulfill({json:{
      models:["claude-sonnet-5-6"],modes:["default","dontAsk"],defaultModel:"claude-sonnet-5-6",defaultMode:"default",
    }}));
    let reconnect=false;
    const docs="mcp__claude_ai_Claude_Docs__read";
    const target="https://claude.ai/artifact/synthetic-target";
    const decisions:unknown[]=[];
    if (width < 800) await page.emulateMedia({reducedMotion:"reduce"});
    await page.routeWebSocket("**/api/org/assistant-chats/*/ws*",socket=>{
      socket.send(JSON.stringify({type:"snapshot",seq:1,
        meta:{taskId:id,status:"idle",sessionId:reconnect ? null : "synthetic-session",model:"claude-sonnet-5-6",mode:"default",unknownLines:0,
          ...(reconnect ? {} : {toolAccess:{restricted:false,tools:["Read","mcp__fixture__lookup"],services:[{name:"fixture",status:"needs-auth"}],skills:["Writing review"],last:{name:docs,outcome:"failed"},partial:true}})},
        items:[{kind:"user",id:"synthetic-user",text:"Review "+target,ts:Date.parse(at)},
          {kind:"tool",id:"synthetic-tool",name:docs,input:{},status:"error"},
          {kind:"assistant_text",id:"synthetic-answer",text:"I could not read the target.",done:true}]}));
      socket.onMessage(message=>{
        const frame=JSON.parse(String(message));
        if(frame.type==="ping") socket.send(JSON.stringify({type:"pong"}));
        else decisions.push(frame);
      });
    });
    await page.goto("/chat/"+id+"?assistant=designer");
    const tools=page.getByTestId("chat-tool-access");
    await expect(tools.getByText("Access issue")).toBeVisible();
    await expect(tools.getByRole("link",{name:"Open in Claude"})).toHaveAttribute("href",target);
    await page.screenshot({path:info.outputPath("session-tools-collapsed.png")});
    await tools.getByText("Tools",{exact:true}).click();
    await expect(tools.getByText("Sign-in required",{exact:true})).toBeInViewport();
    await expect(tools.getByText("mcp__fixture__lookup",{exact:true})).toBeVisible();
    await expect(page.getByTestId("chat-input")).toBeInViewport();
    await tools.getByRole("region",{name:"Last tool call"}).scrollIntoViewIfNeeded();
    await expect(tools.getByText(/Call failed/)).toBeInViewport();
    await tools.getByRole("region",{name:"Service connections"}).scrollIntoViewIfNeeded();
    await page.screenshot({path:info.outputPath("session-tools-expanded.png")});
    if (width <= 390) {
      await page.setViewportSize({width,height:480});
      await page.getByTestId("chat-input").focus();
      await expect(page.getByTestId("chat-input")).toBeInViewport();
      await expect(tools.getByText("Tools",{exact:true})).toBeInViewport();
      await page.screenshot({path:info.outputPath("session-tools-short.png")});
      await page.setViewportSize({width,height});
    }
    expect(decisions).toEqual([]);
    reconnect=true;
    await page.reload();
    await expect(tools.getByText("Not checked",{exact:true})).toBeVisible();
    await expect(tools.getByRole("link",{name:"Open in Claude"})).toHaveCount(0);
    expect(decisions).toEqual([]);
  });
  test("refines focus using the shared chat policy and explicitly returns an editable reply", async ({page},info)=>{
    const frames: Array<{conversationId:string; frame:Record<string,unknown>}>=[];
    const history = new Map<string,Array<Record<string,unknown>>>();
    let focusSaves=0;
    await page.route("**/api/org/skill-creator",route=>route.fulfill({json:{drafts:[]}}));
    await page.route("**/api/org/assistant-chats",route=>route.fulfill({json:{conversations:[],contexts:[]}}));
    await page.route("**/api/org/assistant-chats/options/designer",route=>route.fulfill({json:{
      models:["claude-sonnet-5-6","claude-haiku-5-5"],modes:["default","plan","dontAsk"],defaultModel:"claude-sonnet-5-6",defaultMode:"default",
    }}));
    await page.route("**/api/org/leads/designer/learnings/list",route=>route.fulfill({json:{lines:[],unfolded:0,listHash:"0123456789abcdef",remind:false}}));
    await page.route("**/api/org/leads/designer/learnings/reconcile",route=>route.fulfill({json:{promoted:0,pending:0,tooLong:0}}));
    await page.route("**/api/org/leads/designer/settings/focus",route=>{
      focusSaves++;
      return route.fulfill({status:200,json:{}});
    });
    await page.routeWebSocket("**/api/org/assistant-chats/*/ws*",socket=>{
      const conversationId=new URL(socket.url()).pathname.split("/").at(-2)!;
      const snapshot=(seq:number)=>socket.send(JSON.stringify({type:"snapshot",seq,meta:{taskId:conversationId,status:"idle",sessionId:history.has(conversationId)?"synthetic-focus-session":null,model:history.has(conversationId)?"claude-sonnet-5-6":null,mode:history.has(conversationId)?"plan":null,unknownLines:0},
        items:history.get(conversationId)??[]}));
      snapshot(1);
      socket.onMessage(message=>{
        const frame=JSON.parse(String(message));
        if(frame.type==="ping")return socket.send(JSON.stringify({type:"pong"}));
        frames.push({conversationId,frame});
        if(frame.type==="send"){
          history.set(conversationId,[{kind:"user",id:"focus-user",clientId:frame.clientId,text:frame.text,ts:Date.parse(at)},
            {kind:"assistant_text",id:"focus-answer",text:"Notice how I shorten form labels.",done:true}]);
          snapshot(2);
        }
      });
    });
    await page.goto("/org/assistants/designer?tab=learning");
    await page.getByTestId("edit-focus").click();
    await page.getByLabel("New focus").fill("Review concise labels");
    await page.getByRole("button",{name:"Help me refine"}).click();
    const advice=page.getByTestId("focus-advice-dialog");
    await expect(advice.getByTestId("chat-input")).toHaveValue(/Review concise labels/);
    await expect(advice.getByTestId("chat-chip-mode")).toHaveAccessibleName("Permission mode: Ask before edits");
    await advice.getByTestId("chat-chip-mode").click();
    await page.getByRole("menuitem",{name:/Plan mode/}).click();
    await advice.getByTestId("chat-send").click();
    await expect(advice.getByText("Notice how I shorten form labels.")).toBeVisible();
    expect(frames.filter(entry=>entry.frame.type==="send")).toHaveLength(1);
    expect(frames.find(entry=>entry.frame.type==="send")?.frame).toMatchObject({assistantOptions:{model:"claude-sonnet-5-6",mode:"plan"}});
    await expect(advice.getByTestId("chat-input")).toBeInViewport();
    await expect(advice.getByTestId("chat-input")).toHaveCSS("background-color","rgba(0, 0, 0, 0)");
    await expect(advice.getByRole("button",{name:"Use reply as focus"})).toBeInViewport();
    await page.screenshot({path:info.outputPath("focus-conversation.png")});
    if (width <= 390) {
      await page.setViewportSize({width,height:480});
      await advice.getByTestId("chat-input").focus();
      for (const control of [
        advice.getByTestId("chat-input"), advice.getByTestId("chat-send"),
        advice.getByTestId("chat-chip-model"), advice.getByTestId("chat-chip-mode"),
        advice.getByRole("button",{name:"Back to focus"}), advice.getByRole("button",{name:"Use reply as focus"}),
        advice.getByText("Notice how I shorten form labels.",{exact:true}),
      ]) {
        await expect(control).toBeInViewport({ratio:0.95});
        expect(await control.evaluate(el=>{
          const box=el.getBoundingClientRect();
          const hit=document.elementFromPoint(box.left+box.width/2,box.top+box.height/2);
          return el===hit || !!hit && el.contains(hit);
        })).toBe(true);
      }
      await page.screenshot({path:info.outputPath("focus-short.png")});
      await page.setViewportSize({width,height});
    }
    await advice.getByRole("button",{name:"Back to focus"}).click();
    await page.getByRole("button",{name:"Help me refine"}).click();
    await expect(advice.getByText("Notice how I shorten form labels.")).toBeVisible();
    await advice.getByRole("button",{name:"Use reply as focus"}).click();
    await expect(page.getByLabel("Suggested focus (editable)")).toHaveValue("Notice how I shorten form labels.");
    expect(focusSaves).toBe(0);
    await page.screenshot({path:info.outputPath("focus-editable-proposal.png")});
    await page.getByRole("button",{name:"Cancel",exact:true}).click();
    expect(focusSaves).toBe(0);
  });
 });
}
