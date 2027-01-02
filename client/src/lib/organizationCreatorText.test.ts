import { expect,it } from "vitest";
import { organizationAssistantText,organizationUserText } from "./organizationCreatorText";

it("hides verified host context while preserving the original user message",()=>{
  const context="Trusted context with \n and Unicode ü";
  expect(organizationUserText(`LEADWRIGHT_ORG_CONTEXT:${context.length}\n${context}User request`)).toBe("User request");
  expect(organizationUserText("Ordinary message")).toBe("Ordinary message");
  expect(organizationUserText("LEADWRIGHT_ORG_CONTEXT:999999\nprivate data")).toBe("");
});

it("keeps structured suggestions outside the visible conversation even while streaming",()=>{
  expect(organizationAssistantText("Please review.\n```j",false)).toBe("Please review.");
  expect(organizationAssistantText("Please review.\n```json\n{\"suggestion\":{}}\n```",true)).toBe("Please review.");
  expect(organizationAssistantText("```json\n{",false)).toBe("Preparing the suggestion…");
  expect(organizationAssistantText("Ordinary reply",true)).toBe("Ordinary reply");
});
