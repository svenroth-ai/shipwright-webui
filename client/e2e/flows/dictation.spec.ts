import { test, expect } from "@playwright/test";
import { withChatTask } from "../helpers/chat-task";
import { openChat } from "../helpers/tablet-density";

const settings = { enabled:true, provider:"local", model:"turbo", inputLanguage:"de", outputLanguage:"de-CH",
  mode:"verbatim", instructions:"", terms:["Shipwright"], corrections:[{from:"ship right",to:"Shipwright"}] };
for (const [width,height] of [[390,844],[820,1180],[1180,820],[1440,900]]) {
  test.describe(`Dictation ${width}`, () => {
    test.use({ viewport:{width,height}, hasTouch: width < 1440, isMobile: width === 390 });
    // @covers FR-01.86
    test("settings and keyboard-free recording preserve the composer", async ({page,request},info) => {
      test.setTimeout(90_000);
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
      await withChatTask(request,"Synthetic dictation",true,async taskId=>{
        await openChat(page,taskId);
        if (width === 820) await page.getByRole("button",{name:"Expand terminal"}).click();
        else if (width !== 390) await page.getByTestId("terminal-maximize").click();
        const composer=page.getByTestId("chat-input");
        await composer.fill("My unsent message.");
        await composer.blur();
        await page.getByRole("button",{name:"Dictate message"}).click();
        await expect(page.getByRole("button",{name:"Stop recording"})).toBeVisible();
        await page.screenshot({path:info.outputPath("dictation-recording.png")});
        await page.getByRole("button",{name:"Stop recording"}).click();
        await expect(composer).toHaveValue("My unsent message. Please check the current draft.");
        await page.screenshot({path:info.outputPath("dictation-inserted.png")});
        await expect(page.getByTestId("chat-send")).toBeEnabled();
      });
    });
  });
}
