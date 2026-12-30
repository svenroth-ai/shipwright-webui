import { expect,test } from "@playwright/test";
import { mkdirSync,writeFileSync } from "node:fs";
import path from "node:path";
import { guardedLeadsRoot,removeLeadsPath } from "../helpers/leads-home-guard";
import { LEADWRIGHT_STATE_FILE,leadwrightStateJson } from "../helpers/leadwright-state";

const root=guardedLeadsRoot();
const id="114560b1-32ab-4281-a921-123456789abc";
const at="2026-12-28T08:00:00Z";
const contextId="214560b1-32ab-4281-a921-123456789abc";
const sizes=[[320,740],[390,844],[820,1180],[1440,900]] as const;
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
   await page.getByRole("textbox",{name:"Message UX Designer"}).fill("Review the synthetic accessibility checklist.");
   await page.getByRole("button",{name:"Send",exact:true}).click();
   await expect.poll(()=>sent.length).toBe(1);
   expect(sent[0]).toMatchObject({type:"send",assistantOptions:{model:"claude-haiku-5-5",mode:"plan"}});
   // The first acknowledgement was lost. A reconnect and outer spaces preserve the same send.
   await page.reload();
   const input=page.getByRole("textbox",{name:"Message UX Designer"});
   await expect(input).toHaveValue("Review the synthetic accessibility checklist.");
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
   await assignment.getByLabel("Assign to").selectOption("writer");
   await assignment.getByLabel("Use a conversation message").selectOption(`${history[0].turnId}:reply`);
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
 });
}
