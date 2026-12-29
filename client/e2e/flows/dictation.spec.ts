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
