import { changeMenuOrInput } from "../../test/changeMenuOrInput";
import { useState } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { DecisionLineEditor } from "./DecisionLineEditor";
import { listAssistantChats } from "../../lib/assistantChatApi";

vi.mock("../../lib/assistantChatApi",async importOriginal=>({...await importOriginal<typeof import("../../lib/assistantChatApi")>(),listAssistantChats:vi.fn()}));
describe("editable learning destination",()=>{
  it("offers only eligible contexts, keeps the edited rule and explicitly chooses a destination",async()=>{
    const original="Learning (this lead, importance 3): Use readable text";
    const contextId="00000000-0000-4000-8000-000000000001";
    vi.mocked(listAssistantChats).mockResolvedValue({conversations:[],contexts:[
      {contextId,revision:4,name:"Design product",brief:"Synthetic",assistantIds:["designer"],references:[]},
      {contextId:"00000000-0000-4000-8000-000000000002",revision:2,name:"Other product",brief:"Synthetic",assistantIds:["writer"],references:[]},
    ]});
    const onSave=vi.fn();
    function Editor(){
      const [value,setValue]=useState(original);
      return <DecisionLineEditor rowKey="rule" leadId="designer" value={value} original={original} disabled={false} learning onChange={setValue} onSave={()=>onSave(value)} onApprove={()=>onSave(value)} onCancel={()=>undefined}/>;
    }
    render(<QueryClientProvider client={new QueryClient()}><Editor/></QueryClientProvider>);
    const field=screen.getByRole("button",{name:/Where should this learning apply/});
    fireEvent.click(field);
    await waitFor(()=>expect(screen.getByRole("menuitemradio",{name:/Design product/})).toBeInTheDocument());
    expect(screen.queryByRole("menuitemradio",{name:/Other product/})).toBeNull();
    fireEvent.keyDown(screen.getByRole("menu"),{key:"Escape"});
    changeMenuOrInput(screen.getByLabelText("What should the assistant learn?"),{target:{value:"Use accessible contrast"}});
    changeMenuOrInput(field,{target:{value:`context ${contextId}@4`}});
    fireEvent.click(screen.getByRole("button",{name:"Save draft"}));
    expect(onSave).toHaveBeenLastCalledWith(`Learning (context ${contextId}@4, importance 3): Use accessible contrast`);
    changeMenuOrInput(field,{target:{value:"all"}});
    fireEvent.click(screen.getByRole("button",{name:"Save and approve"}));
    expect(onSave).toHaveBeenLastCalledWith("Learning (all leads, importance 3): Use accessible contrast");
  });
});
