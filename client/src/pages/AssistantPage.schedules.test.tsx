import { fireEvent,screen,waitFor } from "@testing-library/react";
import { changeMenuOrInput } from "../test/changeMenuOrInput";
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
  }, 15_000);
  it("saves first Monday of a month and each quarter without a day-of-month value",async()=>{
    setup(view({stage:"watches",wake:{schedule:null,event:null,from:null}}));
    const calls=stubFetch({"POST /api/org/leads/planner/settings/schedules":{status:200,body:{id:"planner",rev:5,changed:true}}});
    renderPage();
    fireEvent.click(await screen.findByRole("radio",{name:"Settings"}));
    fireEvent.click(await screen.findByRole("link",{name:"Schedule and output"}));
    fireEvent.click(await screen.findByTestId("assistant-edit-schedules"));
    fireEvent.click(screen.getByRole("button",{name:"Add observation schedule"}));
    fireEvent.click(screen.getByRole("button",{name:"Add work schedule"}));
    changeMenuOrInput(screen.getByRole("button",{name:"Observation 1 repeats"}),{target:{value:"monthly"}});
    changeMenuOrInput(screen.getByRole("button",{name:"Observation 1 repeat on"}),{target:{value:"weekday"}});
    changeMenuOrInput(screen.getByRole("button",{name:"Work 1 repeats"}),{target:{value:"quarterly"}});
    changeMenuOrInput(screen.getByRole("button",{name:"Work 1 repeat on"}),{target:{value:"weekday"}});
    fireEvent.change(screen.getByRole("textbox",{name:"Work brief"}),{target:{value:"Plan marketing work"}});
    fireEvent.click(screen.getByRole("button",{name:"Save schedules"}));
    await waitFor(()=>expect(posts(calls)).toHaveLength(1));
    const schedules=(posts(calls)[0].body as {change:{schedules:{observation:Record<string,unknown>[];work:Record<string,unknown>[]}}}).change.schedules;
    expect(schedules.observation[0]).toMatchObject({frequency:"monthly",weekday:1,occurrence:1});
    expect(schedules.work[0]).toMatchObject({frequency:"quarterly",weekday:1,occurrence:1,month:1});
    expect(schedules.observation[0]).not.toHaveProperty("day");
    expect(schedules.work[0]).not.toHaveProperty("day");
  }, 15_000);

  it("previews the actual saved first-Monday work brief before raising autonomy",async()=>{
    setup(view({stage:"watches",schedules:{observation:[],work:[{frequency:"quarterly",month:1,weekday:1,occurrence:1,timezone:"Europe/Zurich",times:["10:00"],brief:"Plan the quarter"}]}}));
    const calls=stubFetch({});
    renderPage();
    fireEvent.click(await screen.findByRole("radio",{name:"Settings"}));
    fireEvent.click(await screen.findByTestId("settings-nav-role"));
    fireEvent.click(await screen.findByTestId("assistant-stage-proposes"));
    const preview=screen.getByTestId("assistant-stage-confirm");
    expect(preview).toHaveTextContent("Plan the quarter");
    expect(preview).toHaveTextContent("Every quarter, first month on the first Monday at 10:00 (Europe/Zurich)");
    expect(preview).toHaveTextContent("subject to access, runtime and budget");
    expect(posts(calls)).toEqual([]);
    fireEvent.click(screen.getByTestId("assistant-stage-confirm-no"));
    expect(screen.queryByTestId("assistant-stage-confirm")).toBeNull();
  });

});
