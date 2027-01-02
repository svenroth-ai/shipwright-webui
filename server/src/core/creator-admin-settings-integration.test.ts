import { mkdtempSync,rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach,expect,it,vi } from "vitest";
import { CreatorAdminCoordinator } from "./creator-admin-coordinator.js";
import { adminSuggestion } from "./creator-admin-contract.js";
import { makeAssistant,writeAssistants } from "../test/leadwright-state-fixture.js";
import type { SkillWriteRouteDeps } from "../routes/org-skill-write.js";

const roots:string[]=[];afterEach(()=>{for(const root of roots.splice(0))rmSync(root,{recursive:true,force:true});});
it("never authorizes a model-invented root and binds the exact triggering operator path to one-shot approval",async()=>{
  const root=mkdtempSync(path.join(os.tmpdir(),"creator-settings-card-"));roots.push(root);
  const existing=path.join(root,"Existing"),requested=path.join(root,"New folder");
  const people={marketing:makeAssistant("marketing",{readRoots:[existing],writeRoots:[]})};writeAssistants(root,people);
  const run=vi.fn(async(_root,_args,options)=>{
    people.marketing={...people.marketing,rev:people.marketing.rev+1,...options.input.change};writeAssistants(root,people);
    return {kind:"ok",reply:{id:"marketing",ok:true}};
  });
  const deps={leadsRoot:root,honoHost:"127.0.0.1",leadwrightCheckoutRoot:undefined,operatorGuard:async (_c,next)=>next(),runOperatorCli:run} as unknown as SkillWriteRouteDeps;
  const admin=new CreatorAdminCoordinator(deps,()=>100);
  const proposal=adminSuggestion({kind:"setting",assistantId:"marketing",group:"roots",change:{scope:"read",operation:"add",path:requested}})!;
  expect(proposal).not.toBeNull();
  expect(await admin.preview("b","w","invented",proposal,100,"Allow the folder I mentioned earlier.")).toMatchObject({status:"unavailable"});
  expect(run).not.toHaveBeenCalled();
  const result=await admin.preview("b","w","explicit",proposal,100,`Please allow this exact folder: "${requested}".`);
  expect(result.status).toBe("pending");if(result.status!=="pending")throw Error("Expected card");
  expect(result.card.before).toContain(existing);expect(result.card.after).toContain(requested);
  expect(await admin.decide("b","w","explicit",result.card.id,true,()=>true,true)).toMatchObject({status:"applied"});
  expect(people.marketing.readRoots).toEqual([existing,requested]);expect(people.marketing.writeRoots).toEqual([]);
  expect(await admin.decide("b","w","explicit",result.card.id,true,()=>true,true)).toMatchObject({status:"stale"});expect(run).toHaveBeenCalledTimes(1);
});
