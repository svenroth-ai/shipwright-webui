import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DictationSettingsCard } from "./DictationSettingsCard";

const form = {enabled:false,provider:"local",model:"turbo",inputLanguage:"de",outputLanguage:"de",mode:"verbatim",instructions:"",terms:[],corrections:[]};
afterEach(()=>vi.unstubAllGlobals());
// @covers FR-01.86
it("preserves unsaved settings on a readiness check and saves a correction explicitly",async()=>{
 const get=vi.fn(async (_url:string,init?:RequestInit)=>new Response(JSON.stringify({data:{settings:init?.method==="PUT"?JSON.parse(String(init.body)):form,ready:false,issue:"Local model unavailable",revision:"r1"}})));
 vi.stubGlobal("fetch",get);
 render(<DictationSettingsCard active/>);
 fireEvent.click(await screen.findByRole("checkbox",{name:"Enable dictation"}));
 fireEvent.click(screen.getByRole("button",{name:"+ Add correction"}));
 fireEvent.change(screen.getByLabelText("Spoken"),{target:{value:"ship right"}});
 fireEvent.change(screen.getByLabelText("Write instead"),{target:{value:"Shipwright"}});
 fireEvent.click(screen.getByRole("button",{name:"Check again"}));
 await waitFor(()=>expect(screen.getByRole("button",{name:"Check again"})).toBeEnabled());
 expect(screen.getByRole("checkbox",{name:"Enable dictation"})).toBeChecked();
 expect(screen.getByLabelText("Spoken")).toHaveValue("ship right");
 fireEvent.click(screen.getByRole("button",{name:"Save settings"}));
 await screen.findByText("Saved.");
 expect(get.mock.calls.find(([,opts])=>opts?.method==="PUT")?.[1]?.body).toContain('"from":"ship right","to":"Shipwright"');
});

// @covers FR-01.86
it("distinguishes a ready provider from unavailable browser microphone capture",async()=>{
  vi.stubGlobal("isSecureContext",false);
  vi.stubGlobal("fetch",vi.fn(async()=>new Response(JSON.stringify({data:{settings:{...form,enabled:true},ready:true,issue:null,revision:"r2"}}))));
  render(<DictationSettingsCard active/>);
  await screen.findByText("Saved settings: provider ready, microphone unavailable in this browser.");
  expect(screen.getByText("Microphone recording requires HTTPS or a localhost connection.")).toBeVisible();
  expect(screen.queryByText("Saved settings: ready to dictate.")).toBeNull();
});
