import { render, screen, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { listAssistantWork } from "../../../lib/assistantChatApi";
import { MemoryRouter } from "react-router-dom";
import { describe, it, expect, vi } from "vitest";
import { AssistantCurrentTasks, assignedOpenTasks, currentTaskAssistant, isActiveBoardTask } from "./AssistantCurrentTasks";
import type { ExternalTask } from "../../../lib/externalApi";
import { useExternalTasks } from "../../../hooks/useExternalTasks";
vi.mock("../../../lib/assistantChatApi",async original=>({...await original<typeof import("../../../lib/assistantChatApi")>(),listAssistantWork:vi.fn().mockResolvedValue({work:[]})}));
vi.mock("../../../hooks/useExternalTasks", () => ({useExternalTasks: vi.fn()}));

function wrapper(children:React.ReactNode, client=new QueryClient({defaultOptions:{queries:{retry:false}}})) {return <QueryClientProvider client={client}><MemoryRouter>{children}</MemoryRouter></QueryClientProvider>;}
const task = (taskId:string, extra:Partial<ExternalTask> = {}) => ({taskId,title:taskId,state:"draft",tags:["lead:ux"], ...extra} as ExternalTask);
describe("Assistant current tasks", () => {
  // @covers FR-01.71
  it("uses Board ownership including reassigned claims and excludes closed tasks", () => {
    const rows=[task("assigned",{claimedBy:"ux"}),task("active",{state:"active",claimedBy:"ux"}),task("creator-only",{state:"active"}),task("other",{claimedBy:"po"}),task("mine",{claimedBy:"ux",tags:["lead:po"]}),task("closed",{state:"done"}),task("parked",{boardColumn:"done"}),task("unknown",{tags:["lead-wait:ux"]})];
    expect(assignedOpenTasks(rows,"ux").map(row=>row.taskId)).toEqual(["assigned","active","mine"]);
    vi.mocked(useExternalTasks).mockReturnValue({data:rows,isLoading:false,isError:false} as unknown as ReturnType<typeof useExternalTasks>);
    render(wrapper(<AssistantCurrentTasks id="ux"/>));
    expect(screen.getByText("In progress · 1")).toBeVisible();
    expect(screen.getByText("Assigned · 2")).toBeVisible();
    expect(screen.getByRole("link",{name:/active.*In progress/})).toHaveAttribute("href","/tasks/active");
    expect(screen.queryByText("other")).toBeNull();
    expect(screen.queryByText("creator-only")).toBeNull();
  });
  // @covers FR-01.71
  it("prioritises a running task even when failed and idle tasks appear earlier on the Board", () => {
    const states = ["launch_failed","jsonl_missing","awaiting_external_start","idle","active"] as const;
    const rows = states.map(state=>task(state,{state,claimedBy:"ux",boardColumn:"in_progress"}));
    expect(assignedOpenTasks(rows,"ux").find(isActiveBoardTask)?.taskId).toBe("active");
    vi.mocked(useExternalTasks).mockReturnValue({data:rows,isLoading:false,isError:false} as unknown as ReturnType<typeof useExternalTasks>);
    render(wrapper(<AssistantCurrentTasks id="ux"/>));
    expect(screen.getByText("In progress · 1")).toBeVisible();
    expect(screen.getByRole("link",{name:/launch_failed.*Start failed/})).toBeVisible();
    expect(screen.getByRole("link",{name:/jsonl_missing.*Session unavailable/})).toBeVisible();
    expect(screen.getByRole("link",{name:/awaiting_external_start.*Waiting to start/})).toBeVisible();
  });

  // @covers FR-01.71
  it("uses an explicit linked assignment only when no conflicting claim or other assignee exists",()=>{
    const assignment={conversationId:"conversation",requestId:"request",id:"assignment",owner:"po",assignee:"ux",brief:"Review design",status:"open" as const,at:"",updatedAt:"",taskId:"linked"};
    expect(currentTaskAssistant(task("linked"),[assignment])).toBe("ux");
    expect(currentTaskAssistant(task("linked",{claimedBy:"other"}),[assignment])).toBe("other");
    expect(currentTaskAssistant(task("linked"),[assignment,{...assignment,id:"other",assignee:"po"}])).toBeUndefined();
    expect(currentTaskAssistant(task("linked"),[{...assignment,status:"closed"}])).toBeUndefined();
  });

  // @covers FR-01.71
  it("includes canonical chat work and does not duplicate a linked Board task", async () => {
    const item={conversationId:"conversation",requestId:"request",id:"assignment",owner:"po",assignee:"ux",brief:"Check typography",status:"working" as const,at:"",updatedAt:""};
    vi.mocked(listAssistantWork).mockResolvedValueOnce({work:[item,{...item,id:"duplicate",taskId:"linked",brief:"Do not duplicate"},{...item,id:"foreign",assignee:"po",brief:"Other assistant"}]});
    vi.mocked(useExternalTasks).mockReturnValue({data:[task("linked")],isLoading:false,isError:false} as unknown as ReturnType<typeof useExternalTasks>);
    render(wrapper(<AssistantCurrentTasks id="ux"/>));
    expect(await screen.findByRole("link",{name:/Check typography/})).toHaveAttribute("href","/chat/conversation");
    expect(screen.queryByText("Do not duplicate")).toBeNull();
    expect(screen.queryByText("Other assistant")).toBeNull();
  });
  // @covers FR-01.71
  it("distinguishes unavailable from empty tasks and retries", async () => {
    const retry=vi.fn();
    vi.mocked(useExternalTasks).mockReturnValue({isError:true,refetch:retry} as unknown as ReturnType<typeof useExternalTasks>);
    const client=new QueryClient({defaultOptions:{queries:{retry:false}}});
    const {rerender}=render(wrapper(<AssistantCurrentTasks id="ux"/>,client));
    expect(screen.getByRole("alert")).toBeVisible();
    expect(screen.queryByText("No current Board tasks.")).toBeNull();
    fireEvent.click(screen.getByRole("button",{name:"Try again"})); expect(retry).toHaveBeenCalledOnce();
    vi.mocked(useExternalTasks).mockReturnValue({data:[],isLoading:false,isError:false} as unknown as ReturnType<typeof useExternalTasks>);
    rerender(wrapper(<AssistantCurrentTasks id="ux"/>));
    expect(await screen.findByText("No current Board tasks.")).toBeVisible();
  });
});
