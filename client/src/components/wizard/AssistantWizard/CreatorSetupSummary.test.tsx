import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CreatorSetupSummary, useCreatorSetupDraft } from "./CreatorSetupSummary";
import { readCreatorSetup, saveCreatorSetup, type AssistantCreatorSetup } from "../../../lib/skillCreatorApi";

vi.mock("../../../lib/skillCreatorApi",()=>({readCreatorSetup:vi.fn(),saveCreatorSetup:vi.fn()}));
afterEach(()=>vi.resetAllMocks());

function SetupHarness({ draftId, presentation = "desktop", onContinue }: {
  draftId: string;
  presentation?: string;
  onContinue: (setup: AssistantCreatorSetup) => void;
}) {
  const controller = useCreatorSetupDraft(draftId);
  return <CreatorSetupSummary key={presentation} controller={controller}
    suggestion={{name:"Watcher",stage:"watches",mode:"watcher"}} onContinue={onContinue}/>;
}

describe("editable assistant creator summary",()=>{
  const draftId="draft";
  function open() {
    const onContinue=vi.fn();
    const client=new QueryClient({defaultOptions:{queries:{retry:false},mutations:{retry:false}}});
    vi.mocked(readCreatorSetup).mockResolvedValue({draftId,setupRevision:2,setup:{name:"Designer",mode:"assistant",wizard:{step:"skill"}}});
    const element = (presentation = "desktop", id = draftId) => <QueryClientProvider client={client}><SetupHarness draftId={id} presentation={presentation} onContinue={onContinue}/></QueryClientProvider>;
    const rendered = render(element());
    return {onContinue, client, show: (presentation:string, id = draftId) => rendered.rerender(element(presentation,id))};
  }
  it("explicitly saves edited suggestions, clears obsolete wizard and continues only on success",async()=>{
    const {onContinue}=open();
    await waitFor(()=>expect(screen.getByLabelText("Assistant name")).toHaveValue("Designer"));
    fireEvent.click(screen.getByRole("button",{name:"Use Claude's suggestions"}));
    expect(screen.getByLabelText("Assistant name")).toHaveValue("Watcher");
    expect(screen.getByRole("button",{name:"Continue setup"})).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Expected output"),{target:{value:"Advice"}});
    fireEvent.change(screen.getByLabelText("Stage"),{target:{value:"proposes"}});
    vi.mocked(saveCreatorSetup).mockResolvedValue({draftId,setupRevision:3,setup:{name:"Watcher",stage:"proposes",mode:"watcher",outputName:"Advice"}});
    fireEvent.click(screen.getByRole("button",{name:"Save setup"}));
    await waitFor(()=>expect(screen.getByRole("button",{name:"Continue setup"})).toBeEnabled());
    expect(saveCreatorSetup).toHaveBeenCalledWith(draftId,2,{name:"Watcher",mode:"watcher",stage:"proposes",outputName:"Advice",wizard:undefined});
    fireEvent.click(screen.getByRole("button",{name:"Continue setup"}));
    expect(onContinue).toHaveBeenCalledWith({name:"Watcher",stage:"proposes",mode:"watcher",outputName:"Advice"});
  });
  it("keeps edits and one in-flight save through presentation remounts, scoped to the draft", async () => {
    const {show,onContinue}=open();
    await waitFor(()=>expect(screen.getByLabelText("Assistant name")).toHaveValue("Designer"));
    fireEvent.change(screen.getByLabelText("Assistant name"),{target:{value:"Edited designer"}});
    show("mobile");
    expect(screen.getByLabelText("Assistant name")).toHaveValue("Edited designer");
    expect(screen.getByRole("button",{name:"Continue setup"})).toBeDisabled();
    const stored = {draftId,setupRevision:3,setup:{name:"Edited designer",mode:"assistant" as const,wizard:{step:"skill" as const}}};
    let resolveSave!: (value: typeof stored) => void;
    vi.mocked(saveCreatorSetup).mockImplementation(()=>new Promise(resolve => {resolveSave=resolve;}));
    fireEvent.click(screen.getByRole("button",{name:"Save setup"}));
    await waitFor(()=>expect(saveCreatorSetup).toHaveBeenCalledOnce());
    show("desktop");
    expect(screen.getByLabelText("Assistant name")).toHaveValue("Edited designer");
    expect(screen.getByRole("button",{name:"Save setup"})).toBeDisabled();
    expect(screen.getByRole("button",{name:"Continue setup"})).toBeDisabled();
    resolveSave(stored);
    await waitFor(()=>expect(screen.getByRole("button",{name:"Continue setup"})).toBeEnabled());
    expect(saveCreatorSetup).toHaveBeenCalledWith(draftId,2,stored.setup);
    expect(onContinue).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Assistant name"),{target:{value:"Unsaved only in first draft"}});
    vi.mocked(readCreatorSetup).mockResolvedValue({draftId:"another-draft",setupRevision:1,setup:{name:"Another assistant"}});
    show("mobile","another-draft");
    await waitFor(()=>expect(screen.getByLabelText("Assistant name")).toHaveValue("Another assistant"));
    expect(screen.getByRole("button",{name:"Save setup"})).toBeDisabled();
  });

  it("retains edited fields after a stale save without continuing",async()=>{
    const {onContinue}=open();
    await waitFor(()=>expect(screen.getByLabelText("Assistant name")).toHaveValue("Designer"));
    fireEvent.change(screen.getByLabelText("Assistant name"),{target:{value:"Changed"}});
    vi.mocked(saveCreatorSetup).mockRejectedValue(new Error("stale"));
    fireEvent.click(screen.getByRole("button",{name:"Save setup"}));
    await screen.findByRole("alert");
    expect(screen.getByLabelText("Assistant name")).toHaveValue("Changed");
    expect(screen.getByRole("button",{name:"Continue setup"})).toBeDisabled();
    expect(onContinue).not.toHaveBeenCalled();
  });
});
