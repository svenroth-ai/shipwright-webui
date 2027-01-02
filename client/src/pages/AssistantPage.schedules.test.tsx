import { fireEvent,screen,waitFor } from "@testing-library/react";
import { describe,expect,it,vi } from "vitest";
import { view,stubFetch,posts,setup,renderPage } from "./AssistantPage.edit.fixtures";
vi.mock("../lib/orgApi",async importOriginal=>({...await importOriginal<typeof import("../lib/orgApi")>(),fetchOrgChart:vi.fn(),fetchLeadsRoster:vi.fn(),fetchLeadLearnings:vi.fn()}));
vi.mock("../lib/learningsApi",async importOriginal=>({...await importOriginal<typeof import("../lib/learningsApi")>(),fetchLearningList:vi.fn(),reconcileLearnings:vi.fn().mockResolvedValue({promoted:0,pending:0,tooLong:0})}));
vi.mock("../lib/assistantApi",async importOriginal=>({...await importOriginal<typeof import("../lib/assistantApi")>(),fetchAssistantPage:vi.fn(),fetchAssistantSkillText:vi.fn(),fetchAssistantControl:vi.fn(),fetchAssistantSkillOverview:vi.fn()}));
describe("assistant schedules",()=>{
  it("explicitly replaces existing timing and keeps work configured but inactive while watching",async()=>{
    setup(view({stage:"watches",wake:{schedule:"*/15 * * * *",event:null,from:null}}));
    const calls=stubFetch({"POST /api/org/leads/planner/settings/schedules":{status:200,body:{id:"planner",rev:4,changed:true}}});
    renderPage();
    fireEvent.click(await screen.findByRole("radio",{name:"Settings"}));
    fireEvent.click(await screen.findByRole("link",{name:"Schedule and output"}));
    fireEvent.click(await screen.findByTestId("assistant-edit-schedules"));
    fireEvent.click(screen.getByRole("button",{name:"Add observation schedule"}));
    fireEvent.click(screen.getByRole("button",{name:"Add work schedule"}));
    fireEvent.change(screen.getByLabelText("Work brief"),{target:{value:"Review planned work"}});
    expect(screen.getByRole("button",{name:"Save schedules"})).toBeDisabled();
    expect(screen.getByText(/start only after you promote/)).toBeVisible();
    fireEvent.click(screen.getByRole("checkbox",{name:/Replace the existing timing/}));
    fireEvent.click(screen.getByRole("button",{name:"Save schedules"}));
    await waitFor(()=>expect(posts(calls)).toHaveLength(1));
    expect(posts(calls)[0]).toMatchObject({body:{change:{schedules:{observation:[{frequency:"daily",times:["09:00"]}],work:[{frequency:"daily",times:["09:00"],brief:"Review planned work"}]}}}});
  });
});
