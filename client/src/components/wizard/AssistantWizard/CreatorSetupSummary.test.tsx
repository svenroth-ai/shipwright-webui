import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CreatorSetupSummary } from "./CreatorSetupSummary";
import { readCreatorSetup, saveCreatorSetup } from "../../../lib/skillCreatorApi";

vi.mock("../../../lib/skillCreatorApi",()=>({readCreatorSetup:vi.fn(),saveCreatorSetup:vi.fn()}));
afterEach(()=>vi.resetAllMocks());

describe("editable assistant creator summary",()=>{
  const draftId="draft";
  function open() {
    const onContinue=vi.fn();
    const client=new QueryClient({defaultOptions:{queries:{retry:false},mutations:{retry:false}}});
    vi.mocked(readCreatorSetup).mockResolvedValue({draftId,setupRevision:2,setup:{name:"Designer",mode:"assistant",wizard:{step:"skill"}}});
    render(<QueryClientProvider client={client}><CreatorSetupSummary draftId={draftId} suggestion={{name:"Watcher",stage:"watches",mode:"watcher"}} onContinue={onContinue}/></QueryClientProvider>);
    return {onContinue,client};
  }
  it("explicitly saves edited suggestions, clears obsolete wizard and continues only on success",async()=>{
    const {onContinue}=open();
    await waitFor(()=>expect(screen.getByLabelText("Assistant name")).toHaveValue("Designer"));
    fireEvent.click(screen.getByRole("button",{name:"Use Claude's suggestions"}));
    expect(screen.getByLabelText("Assistant name")).toHaveValue("Watcher");
    expect(screen.getByRole("button",{name:"Continue setup"})).toBeDisabled();
    expect(screen.getByRole("status")).toHaveTextContent("Saving only updates the draft.");
    fireEvent.change(screen.getByLabelText("Expected output"),{target:{value:"Advice"}});
    fireEvent.change(screen.getByLabelText("Stage"),{target:{value:"proposes"}});
    vi.mocked(saveCreatorSetup).mockResolvedValue({draftId,setupRevision:3,setup:{name:"Watcher",stage:"proposes",mode:"watcher",outputName:"Advice"}});
    fireEvent.click(screen.getByRole("button",{name:"Save setup"}));
    await waitFor(()=>expect(screen.getByRole("button",{name:"Continue setup"})).toBeEnabled());
    expect(screen.queryByText("Save your changes to enable Continue setup. Saving only updates the draft.")).toBeNull();
    expect(saveCreatorSetup).toHaveBeenCalledWith(draftId,2,{name:"Watcher",mode:"watcher",stage:"proposes",outputName:"Advice",wizard:undefined});
    fireEvent.click(screen.getByRole("button",{name:"Continue setup"}));
    expect(onContinue).toHaveBeenCalledWith({name:"Watcher",stage:"proposes",mode:"watcher",outputName:"Advice"});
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
