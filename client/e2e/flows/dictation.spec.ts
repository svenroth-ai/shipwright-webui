import { test, expect, type Page } from "@playwright/test";
import { say } from "../helpers/chat-task";
import { openChat, withBoard, withTaskFiles } from "../helpers/tablet-density";

const settings = { enabled:true, provider:"local", model:"turbo", inputLanguage:"de", outputLanguage:"de-CH",
  mode:"verbatim", instructions:"", terms:["Shipwright"], corrections:[{from:"ship right",to:"Shipwright"}] };
async function simulateRecording(page:Page) {
  await page.addInitScript(() => {
        class Recording {
          state = "inactive";
          mimeType = "audio/webm";
          stream = {getTracks:()=>[{stop:()=>{}}]};
          ondataavailable?: (e:{data:Blob})=>void;
          onstop?: ()=>void;
          static isTypeSupported(){return true;}
          start(){this.state="recording";}
          stop(){this.state="inactive";this.ondataavailable?.({data:new Blob(["synthetic"],{type:"audio/webm"})});this.onstop?.();}
        }
        Object.defineProperty(navigator,"mediaDevices",{configurable:true,value:{getUserMedia:async()=>({getTracks:()=>[{stop:()=>{}}]})}});
        Object.defineProperty(window,"MediaRecorder",{configurable:true,value:Recording});
        Object.defineProperty(window,"AudioContext",{configurable:true,value:undefined});
      });
}
for (const [width,height] of [[390,844],[820,1180],[1024,768],[1180,820],[1440,900]]) {
  test.describe(`Dictation ${width}`, () => {
    test.use({ viewport:{width,height}, hasTouch: width === 390 || width === 820 || width === 1180, isMobile: width === 390 });
    // @covers FR-01.86
    test("settings and keyboard-free recording preserve the composer", async ({page,request},info) => {
      test.setTimeout(90_000);
      await page.goto("/");
      const readinessRequest = page.waitForRequest(req => req.url().endsWith("/api/settings/dictation"));
      const readinessStatus = await page.evaluate(async()=> (await fetch("/api/settings/dictation",{cache:"no-store"})).status);
      const requestHeaders = await (await readinessRequest).allHeaders();
      console.info("Readiness browser headers", {status:readinessStatus, origin:!!requestHeaders.origin, referer:!!requestHeaders.referer, fetchSite:requestHeaders["sec-fetch-site"] ?? "absent"});
      expect(readinessStatus).toBe(200);
      let saved = {...settings};
      await page.route("**/api/settings/dictation", async route => {
        if (route.request().method() === "PUT") saved = route.request().postDataJSON();
        await route.fulfill({json:{data:{settings:saved,ready:saved.enabled,revision:"synthetic",issue:null}}});
      });
      await page.route("**/api/dictation", route => route.fulfill({json:{data:{text:"Please check the current draft."}}}));
      page.on("pageerror", error => console.error("Browser error:", error.message));
      await page.goto("/settings/dictation");
      await expect(page.getByRole("checkbox",{name:"Enable dictation"})).toBeChecked();
      await page.getByRole("button",{name:"+ Add correction"}).click();
      await page.getByLabel("Spoken",{exact:true}).last().fill("code x");
      await page.getByLabel("Write instead",{exact:true}).last().fill("Codex");
      await page.getByRole("button",{name:"Save settings"}).click();
      await expect(page.getByText("Saved.",{exact:true})).toBeVisible();
      await page.getByTestId("settings-scroll-body").evaluate(el => { el.scrollTop = 0; });
      await page.screenshot({path:info.outputPath("dictation-settings.png")});
      await page.getByRole("button",{name:"+ Add correction"}).scrollIntoViewIfNeeded();
      await page.screenshot({path:info.outputPath("dictation-dictionary.png")});
      await simulateRecording(page);
      await withTaskFiles(page,request,"Synthetic dictation",async taskId=>{
        await openChat(page,taskId);
        const composer=page.getByTestId("chat-input");
        await expect(page.getByRole("button",{name:"Dictate message"})).toBeVisible();
        // Another device changes settings while this ordinary chat stays open.
        saved = {...settings,enabled:false};
        await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent("pageshow")));
        await expect(page.getByRole("button",{name:"Dictate message"})).toHaveCount(0);
        saved = {...settings,enabled:true};
        await composer.click();
        await expect(page.getByRole("button",{name:"Dictate message"})).toBeVisible();
        await composer.fill("My unsent message.");
        await composer.blur();
        const mic=page.getByRole("button",{name:"Dictate message"});
        await expect(mic).toBeVisible();
        await mic.click({trial:true});
        await page.screenshot({path:info.outputPath("ordinary-chat-microphone.png")});
        await mic.click();
        await expect(page.getByRole("button",{name:"Stop recording"})).toBeVisible();
        await page.screenshot({path:info.outputPath("dictation-recording.png")});
        await page.getByRole("button",{name:"Stop recording"}).click();
        await expect(composer).toHaveValue("My unsent message. Please check the current draft.");
        await page.screenshot({path:info.outputPath("dictation-inserted.png")});
        await expect(page.getByTestId("chat-send")).toBeEnabled();
        await say(page,"agent");
        await expect(page.getByTestId("chat-stop")).toBeVisible();
        await mic.click({trial:true});
        await page.screenshot({path:info.outputPath("ordinary-chat-running.png")});
      });
    });
    // @covers FR-01.86
    test("Send finishes dictation and submits one complete chat frame", async ({page,request},info) => {
      const frames: {type:string;text?:string;clientId?:string}[] = [];
      page.on("websocket", socket => {
        if (!/\/api\/chat\/[^/]+\/ws/.test(socket.url())) return;
        socket.on("framesent", ({payload}) => {
          try {
            const frame = JSON.parse(String(payload));
            if (frame.type === "send") frames.push(frame);
          } catch { /* ignore non-JSON transport frames */ }
        });
      });
      await simulateRecording(page);
      await page.route("**/api/settings/dictation", route => route.fulfill({json:{data:{settings,ready:true,revision:"synthetic",issue:null}}}));
      let finish!: () => void;
      let delay = new Promise<void>(resolve => { finish = resolve; });
      let uploads = 0;
      await page.route("**/api/dictation", async route => {
        uploads++;
        await delay;
        await route.fulfill({json:{data:{text:"Please check the current draft."}}});
      });
      await withTaskFiles(page,request,"Synthetic finish and send",async taskId => {
        await openChat(page,taskId);
        const input = page.getByTestId("chat-input");
        const send = page.getByTestId("chat-send");
        const audioOnly = width === 390;
        if (!audioOnly) {
          await input.fill("Before after");
          await input.evaluate(el => (el as HTMLTextAreaElement).setSelectionRange(6,6));
        } else {
          await expect(send).toBeDisabled();
        }
        await page.getByRole("button",{name:"Dictate message"}).click();
        await expect(page.getByRole("button",{name:"Stop recording"})).toBeVisible();
        await expect(send).toBeEnabled();
        await page.screenshot({path:info.outputPath("send-recording.png")});
        await send.click();
        await expect(page.getByText("Transcribing before sending…")).toBeVisible();
        await expect(send).toBeDisabled();
        expect(frames).toHaveLength(0);
        if (!audioOnly) await input.press("Enter");
        await page.screenshot({path:info.outputPath("send-transcribing.png")});
        finish();
        const complete = audioOnly ? "Please check the current draft." : "Before Please check the current draft. after";
        await expect.poll(()=>frames.map(frame=>frame.text)).toEqual([complete]);
        expect(uploads).toBe(1);
        await expect(input).toHaveValue("");
        await expect(page.getByText(complete,{exact:true})).toBeVisible();
        await page.screenshot({path:info.outputPath("send-complete.png")});

        await expect(page.getByTestId("chat-pane")).toHaveAttribute("data-status","idle", {timeout:30_000});
        delay = new Promise<void>(resolve => { finish = resolve; });
        await input.fill("Review this draft");
        await page.getByRole("button",{name:"Dictate message"}).click();
        await expect(page.getByRole("button",{name:"Stop recording"})).toBeVisible();
        await send.click();
        await expect(page.getByText("Transcribing before sending…")).toBeVisible();
        await input.fill("Changed after Send");
        await expect(page.getByText("Transcribing…",{exact:true})).toBeVisible();
        finish();
        const revised = "Changed after Send Please check the current draft.";
        await expect(input).toHaveValue(revised);
        expect(frames.map(frame=>frame.text)).toEqual([complete]);
        await page.screenshot({path:info.outputPath("send-edited-unsent.png")});
        await send.click();
        await expect.poll(()=>frames.map(frame=>frame.text)).toEqual([complete,revised]);
        expect(uploads).toBe(2);
      });
    });
    // @covers FR-01.86
    test("local comparison records once, displays model results and never saves automatically",async({page},info)=>{
      const parakeet="parakeet-tdt-0.6b-v3",qwen="qwen3-asr-1.7b";
      const localModels=["turbo",parakeet,qwen].map(model=>({model,installed:true,issue:null}));
      let saved={...settings};
      let puts=0;
      const calls:{model:string;audio:string;revision:string}[]=[];
      await simulateRecording(page);
      await page.route("**/api/settings/dictation",async route=>{
        if(route.request().method()==="PUT"){puts++;saved=route.request().postDataJSON();}
        await route.fulfill({json:{data:{settings:saved,ready:true,issue:null,revision:"comparison-r1",localModels}}});
      });
      await page.route("**/api/dictation",()=>{throw new Error("Comparison must not use the normal dictation endpoint");});
      let release!:()=>void;
      const delayed=new Promise<void>(resolve=>{release=resolve;});
      await page.route("**/api/dictation/compare",async route=>{
        const headers=route.request().headers();
        const model=headers["x-dictation-model"];
        calls.push({model,audio:route.request().postDataBuffer()?.toString("hex")??"",revision:headers["x-dictation-revision"]});
        if(model==="turbo")await delayed;
        if(model===parakeet && calls.length===2)return route.fulfill({status:503,json:{error:"The local model could not recognise this recording."}});
        await route.fulfill({json:{data:{model,text:model===parakeet?"Bitte prüfe die Gestaltung und den Kontrast.":model==="turbo"?"Bitte prüfe die neue Gestaltung.":"Bitte prüfe die neue Gestaltung und den Kontrast.",elapsedMs:model==="turbo"?1250:840,warm:model===qwen}}});
      });
      await page.goto("/settings/dictation");
      await expect(page.getByRole("combobox",{name:/^Local model/})).toHaveValue("turbo");
      await expect(page.getByRole("option",{name:"NVIDIA Parakeet TDT 0.6B V3"})).toBeEnabled();
      const shortcut=page.getByRole("button",{name:"Compare local models",exact:true});
      const left=(element:Element)=>element.getBoundingClientRect().left;
      expect(await shortcut.evaluate(left)).toBeCloseTo(await page.getByRole("combobox",{name:/^Local model/}).evaluate(left),0);
      await page.screenshot({path:info.outputPath("dictation-model-choice.png")});
      const panel=page.getByRole("region",{name:"Compare local models"});
      await shortcut.click();
      await expect(panel).toBeFocused();
      await panel.getByRole("button",{name:"Record sample"}).click();
      await expect(panel.getByRole("button",{name:"Stop recording"})).toBeInViewport({ratio:1});
      await page.screenshot({path:info.outputPath("dictation-comparison-recording.png")});
      await panel.getByRole("button",{name:"Stop recording"}).click();
      try{
        await expect.poll(()=>calls.length).toBe(1);
        await expect(page.getByRole("button",{name:"Save settings"})).toBeDisabled();
        await expect(panel.getByText("Transcribing…",{exact:true})).toBeVisible();
        await page.screenshot({path:info.outputPath("dictation-comparison-progress.png")});
      }finally{release();}
      await expect(panel.getByText("Bitte prüfe die neue Gestaltung und den Kontrast.")).toBeVisible();
      await expect(panel.getByText("Bitte prüfe die neue Gestaltung.",{exact:true})).toBeVisible();
      await expect(panel.getByText("The local model could not recognise this recording.")).toBeVisible();
      await expect(panel.getByText("Already loaded")).toBeVisible();
      expect(calls.map(call=>call.model)).toEqual(["turbo",parakeet,qwen]);
      expect(calls.every(call=>call.audio===calls[0].audio && call.audio.length>0 && call.revision==="comparison-r1")).toBe(true);
      expect(puts).toBe(0);
      await panel.getByRole("article",{name:"Whisper Turbo"}).scrollIntoViewIfNeeded();
      await page.screenshot({path:info.outputPath("dictation-comparison-results.png")});
      await panel.getByRole("article",{name:"Qwen3-ASR 1.7B"}).scrollIntoViewIfNeeded();
      await page.screenshot({path:info.outputPath("dictation-comparison-results-end.png")});
      // A new sample replaces all prior results, including the transient failure.
      await panel.getByRole("button",{name:"Record sample"}).click();
      await panel.getByRole("button",{name:"Stop recording"}).click();
      await expect(panel.getByText("Bitte prüfe die Gestaltung und den Kontrast.")).toBeVisible();
      await expect(panel.getByText("Already loaded")).toBeVisible();
      await expect(panel.getByText("Failed")).toHaveCount(0);
      await panel.getByRole("article",{name:"Qwen3-ASR 1.7B"}).scrollIntoViewIfNeeded();
      await page.screenshot({path:info.outputPath("dictation-comparison-success.png")});
      await page.getByRole("combobox",{name:/^Local model/}).selectOption(qwen);
      expect(puts).toBe(0);
      await page.getByRole("button",{name:"Save settings"}).click();
      await expect(page.getByText("Saved.",{exact:true})).toBeVisible();
      expect(puts).toBe(1);
      expect(saved.model).toBe(qwen);
    });

    // @covers FR-01.38
    test("task fields dictate independently without submitting", async ({page,request},info) => {
      test.setTimeout(90_000);
      await page.route("**/api/settings/dictation",route=>route.fulfill({json:{data:{settings,ready:true,revision:"synthetic",issue:null}}}));
      let transcriptGate: Promise<void> | undefined;
      await page.route("**/api/dictation",async route=>{
        await transcriptGate;
        await route.fulfill({json:{data:{text:"synthetic words"}}});
      });
      await simulateRecording(page);
      await withBoard(page,request,async(projectId)=>{
        await page.route(`**/api/external/projects/${projectId}/actions`, async route => {
          const response = await route.fetch();
          const catalog = await response.json();
          catalog.actions.push({id:"new-custom-dictation",label:"Custom draft",kind:"external_launch",command_template:"claude"});
          catalog.fromUser = true;
          await route.fulfill({response,json:catalog});
        });
        await page.goto("/");
        for (const [item,mode] of [["plain-claude-button","new-plain"],["create-menu-item-new-iterate","new-iterate"],["create-menu-item-new-task","new-task"],["create-menu-item-new-custom-dictation","generic"]]) {
          await page.getByTestId("create-menu-caret").click();
          await page.getByTestId(item).click();
          const dialog=page.getByTestId("new-issue-modal-"+mode);
          const title=dialog.getByTestId("new-issue-title-input");
          const description=dialog.getByTestId("new-issue-description-input");
          await title.fill("Draft title");
          await description.fill("Draft description");
          await title.evaluate((el:HTMLInputElement)=>el.setSelectionRange(5,5));
          await dialog.getByRole("button",{name:"Dictate title"}).click();
          await dialog.getByRole("button",{name:"Stop recording"}).click();
          await expect(title).toHaveValue("Draft synthetic words title");
          await expect(description).toHaveValue("Draft description");
          await description.evaluate((el:HTMLTextAreaElement)=>el.setSelectionRange(el.value.length,el.value.length));
          await dialog.getByRole("button",{name:"Dictate description"}).click();
          const save=dialog.getByTestId("new-issue-save-btn");
          const launch=dialog.getByTestId("new-issue-launch-btn");
          await expect(save).toBeDisabled();
          await expect(launch).toBeDisabled();
          const stopRecording = dialog.getByRole("button",{name:"Stop recording"});
          await expect(stopRecording).toBeInViewport({ratio:1});
          expect(await stopRecording.evaluate(el=>{
            const r=el.getBoundingClientRect();
            return el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
          })).toBe(true);
          await page.screenshot({path:info.outputPath(mode+"-recording.png")});
          let releaseTranscript = () => {};
          transcriptGate = new Promise<void>(resolve => { releaseTranscript = resolve; });
          await stopRecording.click();
          await expect(dialog.getByText("Transcribing…",{exact:true})).toBeVisible();
          await expect(save).toBeDisabled();
          await expect(launch).toBeDisabled();
          await title.press("Enter");
          await expect(dialog).toBeVisible();
          releaseTranscript();
          transcriptGate=undefined;
          await expect(description).toHaveValue("Draft description synthetic words");
          await expect(title).toHaveValue("Draft synthetic words title");
          if (mode === "new-plain") await expect(launch).toBeEnabled();
          await expect(dialog).toBeVisible();
          await page.screenshot({path:info.outputPath(mode+"-inserted.png")});
          await dialog.getByRole("button",{name:"Close"}).click();
        }
      });
    });
  });
}
