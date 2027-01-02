import { mkdtempSync,rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach,expect,it } from "vitest";
import { organizationCreatorInput } from "./organization-creator-input.js";
import { makeAssistant,writeAssistants } from "../test/leadwright-state-fixture.js";

const roots:string[]=[];
afterEach(()=>{for(const root of roots.splice(0))rmSync(root,{recursive:true,force:true});});
function fixture(){const root=mkdtempSync(path.join(os.tmpdir(),"creator-settings-input-"));roots.push(root);return root;}
function split(text:string){const prefix=/^LEADWRIGHT_ORG_CONTEXT:(\d+)\n/.exec(text);if(!prefix)throw Error("Missing scoped context");const end=prefix[0].length+Number(prefix[1]);return {context:text.slice(prefix[0].length,end),user:text.slice(end)};}

it("retains the exact operator turn while keeping configured paths out of model context",()=>{
  const root=fixture();const secretPath=path.join(root,"private-root-marker");
  writeAssistants(root,{marketing:makeAssistant("marketing",{name:"Marketing Lead",readRoots:[secretPath],writeRoots:[]})});
  const requested=path.join(root,"new-user-provided-root");const user=`Allow Marketing Lead to read ${requested}`;
  const output=split(organizationCreatorInput(root,undefined,user,{contexts:[],models:[],pricedModels:[],sharedSkills:[],incomplete:false}));
  expect(output.user).toBe(user);
  expect(output.context).not.toContain(secretPath);
  expect(output.context).not.toContain(requested);
  expect(output.context).toContain("Marketing Lead");
  expect(output.context).toContain("exact absolute path literally supplied by the operator in the current message");
  expect(output.context).toContain("settingsCatalogue");
});
it("explicitly marks unavailable catalogue and incomplete roster instead of presenting it as empty",()=>{
  const root=fixture();
  writeAssistants(root,Object.fromEntries(Array.from({length:65},(_,index)=>[`person-${index}`,makeAssistant(`person-${index}`,{name:`Person ${index}`})])));
  const output=split(organizationCreatorInput(root,undefined,"Who can help?"));
  expect(output.context).toMatch(/partial: some assistants are omitted/);
  expect(output.user).toBe("Who can help?");
  expect(output.context.length).toBeLessThan(40000);
});
