import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { AssistantAssignmentCard, assignmentColumn, assignmentStatus } from "./AssistantAssignmentCard";
import type { AssistantChatWork } from "../../lib/assistantChatApi";

vi.mock("../../hooks/useOrgChart",()=>({useOrgChart:()=>({data:{leads:{designer:{name:"UX Designer"}}}})}));

describe("canonical assistant assignment",()=>{
  const work:AssistantChatWork={conversationId:"conversation",requestId:"request",id:"work",owner:"po",assignee:"designer",brief:"Review the design",status:"open",at:"2026-12-29",updatedAt:"2026-12-29"};
  it.each([["open","Assigned"],["working","In progress"],["returned","Returned for review"],["closed","Completed"],["revoked","Access revoked"],["proposed","Waiting for approval"],["refused","Not accepted"]] as const)("maps %s to honest Board status", (status,label)=>{
    const row={...work,status};
    expect(assignmentStatus(row)).toBe(label);
    expect(assignmentColumn(row)).toBe(status==="closed"?"done":"in_progress");
  });
  it("links the responsible assistant's actual conversation",()=>{
    render(<MemoryRouter><AssistantAssignmentCard work={work}/></MemoryRouter>);
    expect(screen.getByRole("link",{name:"Review the design"})).toHaveAttribute("href","/chat/conversation");
    expect(screen.getByText("UX Designer")).toBeInTheDocument();
    expect(screen.getByText("Assigned")).toBeInTheDocument();
  });
});
