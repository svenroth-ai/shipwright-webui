import { changeMenuOrInput } from "../../../test/changeMenuOrInput";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { mockCreatorSocket } from "../../../test/fakeCreatorSocket";
import type { DraftRequest } from "../../../lib/skillCreatorApi";
import { LearningSkillButton } from "./LearningSkill";
import { creatorDraftScope, readCreatorUnsent, storeCreatorUnsent } from "../../wizard/AssistantWizard/creatorDraftStorage";

const ref = { line: 1, hash: "a".repeat(16) };
const lesson = "Put the project decision first.";
const lines = [
  { ...ref, text: "- 2026-12-15 [importance=3 source=operator scope=lead]: " + lesson + " → decision_log.md ADR-0001 (learning.decision-first)", valid: true, folded: true },
  { line: 2, hash: "b".repeat(16), text: "- 2026-12-15: Unconfirmed rule → beat 2", valid: true, folded: false },
];
const empty = { revision: 0, messages: [], ready: false, costUsd: null };
const plan = { name: "decision-brief", intent: "Write a project decision brief.", capabilities: ["Put the decision first"],
  scenarios: ["Start with the approved project decision."], boundaries: ["Keep a draft."], instructions: "Use the approved decision." };
const ready = { revision: 1, messages: [{ role: "assistant", text: "Here is the checked plan." }],
  source: { assistantId: "planner", learnings: [ref] }, ready: true, costUsd: 0.05, plan, audit: "Keep the successful prompt in the brief." };
const saved = { ...ready, ready: false, revision: 2, folder: "/local/decision-brief" };

afterEach(() => { vi.unstubAllGlobals(); sessionStorage.clear(); });

function mount() {
  const activated = vi.fn();
  const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const rendered = render(<QueryClientProvider client={cache}><LearningSkillButton id="planner" lines={lines}
    disabled={false} onActivated={activated} /></QueryClientProvider>);
  return { ...rendered, activated, cache };
}

async function openCreator() {
  const entry=await screen.findByRole("button",{name:/^(Create a skill from learnings|Resume skill conversation)$/});
  const resumes=entry.textContent==="Resume skill conversation";
  fireEvent.click(entry);
  if(resumes)return;
  expect(await screen.findByRole("checkbox", { name: lesson })).toBeChecked();
  await waitFor(() => expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
}

// @covers FR-01.84
it("passes selected learning references to native chat and requires a separate activation confirmation", async () => {
  const requests: DraftRequest[] = [];
  const opened: unknown[] = [];
  let current: unknown = empty;
  const sent: string[] = [];
  mockCreatorSocket(frame => { sent.push(frame.text); current = ready; });
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/skill-creator/chat")) { opened.push(JSON.parse(String(init?.body))); return Response.json({ id: "creator-test" }); }
    if (!url.endsWith("/skill-creator")) return Response.json({ rev: 7, name: "Studio planner", status: "active" });
    const request = JSON.parse(String(init?.body)) as DraftRequest;
    if ((request.action as string) === "inspect") return Response.json({ problems: [] });
    requests.push(request);
    if (request.action === "save" || request.action === "activate") current = saved;
    return Response.json(current);
  }));
  const { activated, cache, unmount } = mount(); await openCreator();
  const message = await screen.findByLabelText("Message Claude");
  expect(opened).toEqual([{ revision: 0, source: ready.source }]);
  expect(screen.queryByRole("checkbox", { name: "Unconfirmed rule" })).toBeNull();
  changeMenuOrInput(message, { target: { value: "Write a decision brief." } });
  await waitFor(() => expect(screen.getByRole("button", { name: "Send" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
  const save = await screen.findByRole("button", { name: "Save skill" });
  await waitFor(() => expect(save).toBeEnabled()); fireEvent.click(save);
  await waitFor(() => expect(screen.getByRole("button", { name: "Use skill" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Use skill" }));
  expect(screen.getByRole("dialog", { name: "Use this skill for Studio planner?" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" })); expect(activated).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Use skill" })); fireEvent.click(screen.getByRole("button", { name: "Use skill" }));
  await waitFor(() => expect(activated).toHaveBeenCalledOnce());
  expect(requests.filter(request => request.action !== "read").at(-1)).toEqual({ action: "activate", revision: 2, assistantRevision: 7 });
  expect(sent).toEqual(["Write a decision brief."]);
  expect(requests.some(request => request.action === "turn")).toBe(false);
  unmount(); cache.clear();
});

// @covers FR-01.84
it.each([false,true])("withholds another assistant's saved draft and leaves Start over reachable (compact=%s)", async compact => {
  if(compact)vi.stubGlobal("matchMedia",(query:string)=>({matches:query.includes("max-width")||query.includes("coarse"),media:query,addEventListener:vi.fn(),removeEventListener:vi.fn()}));
  const fetch = vi.fn(async (url: string, init?: RequestInit) => JSON.parse(String(init?.body ?? "{}")).action === "inspect" ? Response.json({ problems: [] }) : url.endsWith("/skill-creator")
    ? Response.json({ ...saved, source: { ...saved.source, assistantId: "another" } })
    : Response.json({ rev: 7, name: "Studio planner", status: "active" }));
  vi.stubGlobal("fetch", fetch);
  const { activated, cache, unmount } = mount();
  await openCreator();
  expect(await screen.findByText(/Another skill conversation is saved/)).toBeVisible();
  expect(screen.queryByText("Write a project decision brief.")).toBeNull();
  expect(screen.queryByRole("button", { name: "Use skill" })).toBeNull();
  expect(screen.queryByTestId("creator-overview-sheet")).toBeNull();
  expect(screen.queryByRole("button",{name:/Skill overview/})).toBeNull();
  expect(screen.getByRole("button",{name:"Start over"})).toBeEnabled();
  expect(activated).not.toHaveBeenCalled();
  unmount();
  cache.clear();
});

// @covers FR-01.84
it("keeps unresolved sources visible and sends a natural research request to Claude", async () => {
  let current: unknown = empty;
  const opened: unknown[] = [], confirms: unknown[] = [];
  const inspected: unknown[] = [];
  mockCreatorSocket(frame => { expect(frame.text).toBe("Recherchiere aktuelle Richtlinien"); current = { ...ready, ready: false, audit: undefined, candidate: "Report design", outcome: "clarifying", pendingAction: { kind: "research", topic: "Report design", revision: 1 } }; });
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/chat")) { opened.push(JSON.parse(String(init?.body))); return Response.json({ id: "creator-test" }); }
    if (url.endsWith("/confirm")) { confirms.push(JSON.parse(String(init?.body))); return Response.json({ ok: true }); }
    if (!url.endsWith("/skill-creator")) return Response.json({ rev: 7, skill: "briefs", name: "Studio planner", status: "active" });
    const q = JSON.parse(String(init?.body));
    if (q.action === "inspect") {
      inspected.push(q.source);
      return inspected.length === 1 ? Response.json({ error: "leadwright_failed", reason: "creator-evidence-unavailable" }, { status: 502 }) : Response.json({ problems: [] });
    }
    return Response.json(current);
  }));
  const { cache, unmount } = mount(); await openCreator();
  expect(await screen.findByText(/Your selection is unchanged/)).toBeVisible();
  expect(screen.getByRole("checkbox", { name: lesson })).toBeChecked();
  expect(screen.queryByRole("button", { name: "Exclude unresolved learnings" })).toBeNull();
  changeMenuOrInput(screen.getByLabelText("Skill"), { target: { value: "existing" } });
  fireEvent.click(screen.getByRole("button", { name: "Check again" }));
  changeMenuOrInput(await screen.findByLabelText("Message Claude"), { target: { value: "Recherchiere aktuelle Richtlinien" } });
  await waitFor(() => expect(screen.getByRole("button", { name: "Send" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
  await waitFor(() => expect(screen.getByLabelText("Message Claude")).toHaveValue(""));
  expect(confirms).toEqual([]);
  expect(screen.queryByRole("button", { name: "Confirm public research" })).toBeNull();
  expect(inspected).toEqual([ready.source, ready.source]);
  expect(opened).toEqual([{ revision: 0, base: "briefs", source: ready.source }]);
  unmount(); cache.clear();
});

// @covers FR-01.84
it.each([
  ["Learning changed. Refresh the list.", "This learning changed. Reopen the selection to check its latest wording."],
  ["Personal approval or safe wording could not be verified.", "Personal approval or safe wording could not be verified."],
  ["Source unavailable or access changed.", "The original source is unavailable or its access changed."],
  ["Work outcomes cannot be used as observation evidence.", "This is a work outcome and cannot be used as a personal learning here."],
  ["Unrecognized private detail", "The original source could not be checked. Try again later."],
])("preserves actionable line-specific legacy problems (%s)", async (reason, message) => {
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (!url.endsWith("/skill-creator")) return Response.json({rev:7,name:"Studio planner",status:"active"});
    const request = JSON.parse(String(init?.body));
    return Response.json(request.action === "inspect" ? {problems:[{line:1,reason}]} : empty);
  }));
  const {cache,unmount}=mount(); await openCreator();
  expect(await screen.findByText(message)).toBeVisible();
  expect(screen.getByRole("checkbox", {checked:true})).toBeChecked();
  expect(screen.queryByRole("button", {name:"Exclude unresolved learnings"})).toBeNull();
  unmount(); cache.clear();
});

// @covers FR-01.84
it("opens the improvement conversation for an existing assistant without learnings", async () => {
  mockCreatorSocket(() => { throw new Error("No message expected"); });
  vi.stubGlobal("fetch", vi.fn(async (url: string) => url.endsWith("/chat") ? Response.json({ id: "creator-test" }) : url.endsWith("/skill-creator")
    ? Response.json(empty) : Response.json({ rev: 8, skill: "briefs", name: "Studio planner", status: "active" })));
  const cache = new QueryClient();
  const { unmount } = render(<QueryClientProvider client={cache}><LearningSkillButton skill="briefs" id="planner" lines={[]} disabled={false} onActivated={vi.fn()} /></QueryClientProvider>);
  fireEvent.click(await screen.findByRole("button", { name: "Improve current skill" })); fireEvent.click(await screen.findByRole("button", { name: "Continue" }));
  expect(await screen.findByLabelText("Message Claude")).toBeVisible();
  expect(screen.getByText("Attach a single reference file")).toBeVisible();
  unmount(); cache.clear();
});

// @covers FR-01.84
it("does not describe a conflict on skill-only improvement as a learning approval problem", async () => {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => url.endsWith("/chat")
    ? Response.json({error:"conflict"}, {status:412}) : url.endsWith("/skill-creator")
      ? Response.json(empty) : Response.json({rev:8,skill:"briefs",name:"Studio planner",status:"active"})));
  const cache = new QueryClient();
  const {unmount} = render(<QueryClientProvider client={cache}><LearningSkillButton skill="briefs" id="planner" lines={[]} disabled={false} onActivated={vi.fn()} /></QueryClientProvider>);
  fireEvent.click(await screen.findByRole("button", {name:"Improve current skill"}));
  fireEvent.click(await screen.findByRole("button", {name:"Continue"}));
  expect(await screen.findByText("The saved draft changed. Check it before continuing.")).toBeVisible();
  expect(screen.getByRole("button", {name:"Return later"})).toBeVisible();
  unmount();cache.clear();
});

// @covers FR-01.84
it("never offers to improve the bundled observer without sources", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json(empty)));
  const cache = new QueryClient();
  const { unmount } = render(<QueryClientProvider client={cache}><LearningSkillButton bundledObserver skill="leadwright-observer" id="planner" lines={[]}
    disabled={false} onActivated={vi.fn()} /></QueryClientProvider>);
  await waitFor(() => expect(cache.getQueryData(["skill-creator-resume"])).toEqual(empty));
  expect(screen.queryByRole("button")).toBeNull();
  unmount();
});

// @covers FR-01.84
it("offers only new skill creation for the actual bundled watcher and uses the log's concise labels", async () => {
  const full = "D78C44D47000000000000000000000000";
  const decision = `## ${full} [2026-12-15T09:00:00Z] planner\n\n- Rule\n`;
  const confirmed = { ...lines[0]!, text: lines[0]!.text.replace("ADR-0001", full) };
  vi.stubGlobal("fetch", vi.fn(async (url: string) => url.includes("/file?path=decision_log.md")
    ? new Response(decision) : Response.json({ rev: 7, skill: "leadwright-observer", bundledObserver: true, name: "Watcher", status: "active" })));
  const cache = new QueryClient();
  const { unmount } = render(<QueryClientProvider client={cache}><LearningSkillButton bundledObserver skill="leadwright-observer" id="planner" lines={[confirmed]}
    disabled={false} onActivated={vi.fn()} /></QueryClientProvider>);
  fireEvent.click(await screen.findByRole("button",{name:"Create a skill from learnings"}));
  expect(await screen.findByText("D78C44D47")).toBeVisible();
  expect(screen.queryByText(full)).toBeNull();
  expect(screen.queryByRole("combobox")).toBeNull();
  expect(screen.queryByRole("button", { name: "Improve current skill" })).toBeNull();
  unmount();
  cache.clear();
});

// @covers FR-01.84
it("explicitly attaches a named local reference without sending the unsent goal", async () => {
  const sent: unknown[] = [];
  const staged: unknown[] = [];
  const workspace = { id: "00000000-0000-4000-8000-000000000001", directory: "/local/workspace", draft: "draft.json" };
  mockCreatorSocket(frame => sent.push(frame));
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/chat")) return Response.json({ id: "creator-test", draft: { ...empty, workspace, source: ready.source } });
    if (!url.endsWith("/skill-creator")) return Response.json({ rev: 7, skill: "briefs", name: "Studio planner", status: "active" });
    const q = JSON.parse(String(init?.body));
    if (q.action === "attach") { staged.push(q); return Response.json({ ...empty, workspace, source: ready.source, revision: 1 }); }
    return Response.json(q.action === "inspect" ? { problems: [] } : empty);
  }));
  const { cache, unmount } = mount(); await openCreator();
  const message = "Recherchiere aktuelle UX-Best-Practices und ergänze die Referenzdatei";
  const field = await screen.findByLabelText("Message Claude"); changeMenuOrInput(field, { target: { value: message } });
  fireEvent.click(screen.getByText("Attach a single reference file"));
  changeMenuOrInput(screen.getByLabelText(/Reference file from a skill/), { target: { value: "briefs/references/style.md" } });
  fireEvent.click(screen.getByRole("button", { name: "Add to message" }));
  await waitFor(() => expect(field).toHaveValue(message + "\n\nUse the attached reference style.md (reference.json)."));
  expect(sent).toHaveLength(0); expect(staged).toEqual([{ action: "attach", revision: 0, workspaceId: workspace.id, reference: "briefs/references/style.md" }]);
  await waitFor(() => expect(screen.getByRole("button", { name: "Send" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
  await waitFor(() => expect(sent).toEqual([expect.objectContaining({ text: expect.stringContaining("reference.json") })]));
  unmount(); cache.clear();
});

// @covers FR-01.84
it("hides stale source wording when an earlier draft has the same line number but a different hash", async () => {
  const stale = {...ready, source:{assistantId:"planner",learnings:[{line:1,hash:"f".repeat(16)}]},
    coverage:[{capability:1,lines:[1],treatment:plan.instructions,unresolved:false}]};
  mockCreatorSocket(() => { throw new Error("No model call expected"); });
  vi.stubGlobal("fetch", vi.fn(async (url:string, init?:RequestInit) => {
    if (url.endsWith("/chat")) return Response.json({id:"creator-test"});
    if (!url.endsWith("/skill-creator")) return Response.json({rev:7,skill:"briefs",name:"Studio planner",status:"active"});
    return Response.json(JSON.parse(String(init?.body)).action==="inspect"?{problems:[]}:stale);
  }));
  const {cache,unmount}=mount(); await openCreator();
  if(screen.queryByRole("button",{name:"Continue previous conversation"})) fireEvent.click(screen.getByRole("button",{name:"Continue previous conversation"}));
  await screen.findByLabelText("Message Claude");
  const row=screen.getByText("Put the decision first",{exact:true}).closest("details")!;
  fireEvent.click(row.querySelector("summary")!);
  expect(row).toHaveTextContent("Source 1");
  expect(row).not.toHaveTextContent(lesson);
  unmount();cache.clear();
});

// @covers FR-01.84
it("does not relabel an earlier mapped source when the live learning list changes while chat is open", async () => {
  const accepted = {...ready, coverage:[{capability:1,lines:[1],treatment:plan.instructions,unresolved:false}]};
  mockCreatorSocket(() => { throw new Error("No model call expected"); });
  vi.stubGlobal("fetch", vi.fn(async (url:string, init?:RequestInit) => {
    if (url.endsWith("/chat")) return Response.json({id:"creator-test"});
    if (!url.endsWith("/skill-creator")) return Response.json({rev:7,skill:"briefs",name:"Studio planner",status:"active"});
    return Response.json(JSON.parse(String(init?.body)).action==="inspect"?{problems:[]}:accepted);
  }));
  const {cache,unmount,rerender,activated}=mount(); await openCreator();
  await screen.findByLabelText("Message Claude");
  const row=screen.getByText("Put the decision first",{exact:true}).closest("details")!;
  fireEvent.click(row.querySelector("summary")!);
  expect(row).toHaveTextContent(lesson);
  const changed={...lines[0]!,hash:"f".repeat(16),text:lines[0]!.text.replace(lesson,"A different confirmed learning.")};
  rerender(<QueryClientProvider client={cache}><LearningSkillButton id="planner" lines={[changed,lines[1]!]} disabled={false} onActivated={activated} /></QueryClientProvider>);
  expect(row).toHaveTextContent("Source 1");
  expect(row).not.toHaveTextContent("A different confirmed learning.");
  expect(row).not.toHaveTextContent(lesson);
  unmount();cache.clear();
});

// @covers FR-01.84
it("resumes the saved assistant conversation directly and keeps an unsent message across reopening", async () => {
  const draft = { ...empty, revision: 2, messages: [{ role:"user",text:"Discuss the report" },{role:"assistant",text:"Who reads it?"}], source: ready.source,
    summary: { intent:"Report",capabilities:["Summarise decisions"],openQuestions:["Who reads it?"] } };
  const opened: unknown[] = [];
  mockCreatorSocket(() => { throw new Error("Unexpected send"); });
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/chat")) { opened.push(JSON.parse(String(init?.body))); return Response.json({id:"creator-test"}); }
    if (url.endsWith("/skill-creator")) return Response.json(draft);
    return Response.json({rev:7,name:"Studio planner",status:"active"});
  }));
  const {cache,unmount}=mount();
  fireEvent.click(await screen.findByRole("button",{name:"Resume skill conversation"}));
  const field=await screen.findByLabelText("Message Claude");
  changeMenuOrInput(field,{target:{value:"The project owner"}});
  expect(await screen.findByText("Summarise decisions")).toBeVisible();
  expect(screen.queryByRole("button",{name:"Save skill"})).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:"Back"}));
  fireEvent.click(await screen.findByRole("button",{name:"Resume skill conversation"}));
  expect(await screen.findByLabelText("Message Claude")).toHaveValue("The project owner");
  expect(opened).toHaveLength(2);
  unmount();cache.clear();
});

// @covers FR-01.84
it("retries a saved conversation only on request, retaining its precise selection and unsent text", async () => {
  const draft = { ...empty, revision: 2, workspace: { id: "00000000-0000-4000-8000-000000000001", directory: "/local/workspace", draft: "draft.json" }, source: ready.source };
  const opened: unknown[] = [];
  let response = 502;
  mockCreatorSocket(() => { throw new Error("Unexpected send"); });
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/chat")) {
      opened.push(JSON.parse(String(init?.body)));
      return response === 200 ? Response.json({id:"creator-test",draft}) : Response.json(response === 502
        ? {error:"leadwright_failed",reason:"creator-evidence-unavailable"} : {error:"conflict"}, {status:response});
    }
    if (url.endsWith("/skill-creator")) return Response.json(draft);
    return Response.json({rev:7,name:"Studio planner",status:"active"});
  }));
  storeCreatorUnsent(creatorDraftScope(undefined, draft.source), "Keep my question", 2);
  const {cache,unmount}=mount();
  fireEvent.click(await screen.findByRole("button",{name:"Resume skill conversation"}));
  expect(await screen.findByText(/Your selection and saved conversation are kept/)).toBeVisible();
  expect(opened).toHaveLength(1);
  response = 412;
  fireEvent.click(screen.getByRole("button",{name:"Check again"}));
  expect(await screen.findByText(/saved selection or its approval/)).toBeVisible();
  expect(opened).toHaveLength(2);
  response = 200;
  fireEvent.click(screen.getByRole("button",{name:"Check again"}));
  expect(await screen.findByLabelText("Message Claude")).toHaveValue("Keep my question");
  expect(opened).toEqual(Array.from({length:3}, () => ({revision:2, source:draft.source})));
  unmount();cache.clear();
});

// @covers FR-01.84
it("requires confirmation for a replacement workspace with identical learning references and never replays the old send", async () => {
  const workspace = {id:"00000000-0000-4000-8000-000000000001",directory:"/local/workspace",draft:"draft.json"};
  let current = { ...empty, revision:2, workspace, source:ready.source };
  const opened: unknown[] = [];
  const sent: unknown[] = [];
  mockCreatorSocket(frame => sent.push(frame));
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/chat")) {
      opened.push(JSON.parse(String(init?.body)));
      return opened.length === 1 ? Response.json({error:"creator_changed"},{status:409}) : Response.json({id:"creator-new",draft:current});
    }
    if (url.endsWith("/skill-creator")) return Response.json(current);
    return Response.json({rev:7,name:"Studio planner",status:"active"});
  }));
  storeCreatorUnsent(creatorDraftScope(undefined,current.source),"Old unconfirmed question",2,true,"old-send",workspace.id);
  const {cache,unmount}=mount();
  fireEvent.click(await screen.findByRole("button",{name:"Resume skill conversation"}));
  await screen.findByText("The draft changed. Check the saved draft before continuing.");
  current = {...current,revision:3,workspace:{...workspace,id:"00000000-0000-4000-8000-000000000002"}};
  fireEvent.click(screen.getByRole("button",{name:"Check again"}));
  expect(await screen.findByText(/replaced in another tab/)).toBeVisible();
  expect(opened).toHaveLength(1);
  expect(screen.queryByLabelText("Message Claude")).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:"Continue previous conversation"}));
  expect(await screen.findByLabelText("Message Claude")).toHaveValue("Old unconfirmed question");
  expect(screen.getByText(/An unconfirmed message from the previous conversation/)).toBeVisible();
  expect(opened).toHaveLength(2);
  expect(sent).toEqual([]);
  unmount();cache.clear();
});

// @covers FR-01.84
it("includes only the explicitly selected global Claude skill and reference files with the next message", async () => {
  const sent: unknown[] = [];
  const staged: unknown[] = [];
  const workspace = { id: "00000000-0000-4000-8000-000000000001", directory: "/local/workspace", draft: "draft.json" };
  mockCreatorSocket(frame => sent.push(frame));
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/chat")) return Response.json({id:"creator-test", draft: { ...empty, workspace, source: ready.source }});
    if (!url.endsWith("/skill-creator")) return Response.json({rev:7,name:"Studio planner",status:"active"});
    const req = JSON.parse(String(init?.body));
    if (req.action === "library") return Response.json({skills:[{name:"WritingGuide",references:["references/Style.md","references/Other.md"]}]});
    if (req.action === "attach") { staged.push(req); return Response.json({ ...empty, workspace, source: ready.source, revision: 1 }); }
    if (req.action === "inspect") return Response.json({problems:[]});
    return Response.json(empty);
  }));
  const {cache,unmount}=mount();await openCreator();
  fireEvent.click(await screen.findByText("Use a Claude skill as a reference"));
  fireEvent.click(screen.getByRole("button",{name:"Browse Claude skills"}));
  changeMenuOrInput(await screen.findByLabelText("Claude skill"),{target:{value:"WritingGuide"}});
  fireEvent.click(screen.getByRole("checkbox",{name:"Style.md"}));
  fireEvent.click(screen.getByRole("button",{name:"Attach skill for next message"}));
  await waitFor(() => expect(screen.getByLabelText("Message Claude")).toHaveValue("Use the attached skill WritingGuide as a reference (library.json)."));
  expect(sent).toHaveLength(0);
  expect(staged).toEqual([{ action: "attach", revision: 0, workspaceId: workspace.id, librarySkill: { name: "WritingGuide", references: ["references/Style.md"] } }]);
  await waitFor(()=>expect(screen.getByRole("button",{name:"Send"})).toBeEnabled());
  fireEvent.click(screen.getByRole("button",{name:"Send"}));
  await waitFor(()=>expect(sent).toEqual([expect.objectContaining({text:expect.stringContaining("library.json")})]));
  unmount();cache.clear();
});

// @covers FR-01.84
it("activates a fresh improvement whose selected name resolves to an absolute folder, and recovers from a name conflict", async () => {
  const workspace = { id:"01234567-2222-4333-8444-555555555555", directory:"/local/workspace", draft:"draft.json" as const };
  const source = { assistantId:"planner", learnings:[] };
  let current: Record<string, unknown> = empty;
  const requests: unknown[] = [];
  let sends = 0, saves = 0;
  mockCreatorSocket(() => { if (++sends === 2) current = { ...current, revision:3, ready:false }; });
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const q = JSON.parse(String(init?.body ?? "{}"));
    if (url.endsWith("/chat")) {
      expect(q.base).toBe("briefs");
      current = { ...empty, revision:1, base:"/local/skills/briefs", source, workspace };
      return Response.json({ id:"creator-test", draft:current });
    }
    if (url.endsWith("/summary")) return Response.json({summary:null,revision:current.revision});
    if (!url.endsWith("/skill-creator")) return Response.json({ rev:7, skill:"briefs", name:"Studio planner", status:"active" });
    if (q.action === "inspect") return Response.json({problems:[]});
    if (q.action === "import") {
      requests.push(q);
      current = {...current, revision:sends === 1 ? 2 : 4, ready:true, plan, audit:"Reviewed" };
    }
    if (q.action === "save") {
      requests.push(q);
      if (++saves === 1) return Response.json({error:"validation",reason:"creator-name-conflict"},{status:422});
      current = {...current, revision:5, ready:false, folder:"/local/decision-brief" };
    }
    if (q.action === "activate") requests.push(q);
    return Response.json(current);
  }));
  const cache = new QueryClient(), activated=vi.fn();
  const {unmount}=render(<QueryClientProvider client={cache}><LearningSkillButton id="planner" skill="briefs" lines={[]} disabled={false} onActivated={activated}/></QueryClientProvider>);
  fireEvent.click(await screen.findByRole("button",{name:"Improve current skill"}));
  fireEvent.click(await screen.findByRole("button",{name:"Continue"}));
  const field=await screen.findByLabelText("Message Claude");
  changeMenuOrInput(field,{target:{value:"Prepare an improved draft."}});
  await waitFor(()=>expect(screen.getByRole("button",{name:"Send"})).toBeEnabled());
  fireEvent.click(screen.getByRole("button",{name:"Send"}));
  let review=await screen.findByRole("button",{name:"Prepare skill"});
  await waitFor(()=>expect(review).toBeEnabled());fireEvent.click(review);
  const save=await screen.findByRole("button",{name:"Save skill"});fireEvent.click(save);
  expect(await screen.findByText(/This skill name is already in use/)).toBeVisible();
  changeMenuOrInput(field,{target:{value:"Choose a different name and update the draft."}});
  await waitFor(()=>expect(screen.getByRole("button",{name:"Send"})).toBeEnabled());
  fireEvent.click(screen.getByRole("button",{name:"Send"}));
  await waitFor(()=>expect(screen.queryByText(/This skill name is already in use/)).toBeNull());
  review=await screen.findByRole("button",{name:"Prepare skill"});
  await waitFor(()=>expect(review).toBeEnabled());fireEvent.click(review);
  fireEvent.click(await screen.findByRole("button",{name:"Save skill"}));
  expect(screen.queryByText(/A previous conversation/)).toBeNull();
  fireEvent.click(await screen.findByRole("button",{name:"Use skill"}));
  fireEvent.click(screen.getByRole("button",{name:"Use skill"}));
  await waitFor(()=>expect(activated).toHaveBeenCalledOnce());
  expect(requests.at(-1)).toEqual({action:"activate",revision:5,assistantRevision:7});
  unmount();cache.clear();
});

// @covers FR-01.84
it("offers a safe editable repair request for a checked automatic step without sending it", async () => {
  const workspace = { id:"01234567-2222-4333-8444-555555555555", directory:"/local/workspace", draft:"draft.json" as const };
  const current = { ...empty, revision:1, workspace, source:ready.source };
  const sent: string[] = [];
  let imports = 0;
  mockCreatorSocket(frame => { sent.push(frame.text); });
  vi.stubGlobal("fetch", vi.fn(async (url:string, init?:RequestInit) => {
    const request = JSON.parse(String(init?.body ?? "{}"));
    if (url.endsWith("/chat")) return Response.json({id:"creator-test",draft:current});
    if (url.endsWith("/summary")) return Response.json({summary:null,revision:current.revision});
    if (!url.endsWith("/skill-creator")) return Response.json({rev:7,name:"Studio planner",status:"active"});
    if (request.action === "inspect") return Response.json({problems:[]});
    if (request.action === "import") {
      if (++imports === 1) return Response.json({error:"validation",reason:"creator-step-invalid",detail:"unsafe-raw-message"},{status:422});
      return Response.json({...current,revision:2,ready:true,plan,audit:"Reviewed"});
    }
    return Response.json(current);
  }));
  const {cache,unmount}=mount();
  await openCreator();
  const field=await screen.findByLabelText("Message Claude");
  const review=await screen.findByRole("button",{name:"Prepare skill"});
  await waitFor(()=>expect(review).toBeEnabled());
  fireEvent.click(review);
  const fix=await screen.findByRole("button",{name:"Ask Claude to fix it"});
  expect(screen.getByText(/automatic checks could not be validated/)).toBeVisible();
  expect(screen.queryByText("unsafe-raw-message")).toBeNull();
  changeMenuOrInput(field,{target:{value:"Keep the original examples."}});
  fireEvent.click(fix);
  await waitFor(()=>expect(field).toHaveValue("Keep the original examples.\n\nPlease correct the skill’s automatic checks. Give each step a unique name, use at most eight including retained steps, and use one pure JavaScript arrow function (input, config) => string per step. Every example must produce its exact expected output. Preserve the intended behaviour and requirements, then prepare the updated draft for review."));
  expect(fix).toBeDisabled();
  expect(screen.getByRole("button",{name:"Review again"})).toBeDisabled();
  expect(sent).toEqual([]);
  fireEvent.click(screen.getByRole("button",{name:"Send"}));
  await waitFor(()=>expect(screen.queryByText(/automatic checks could not be validated/)).toBeNull());
  expect(sent).toHaveLength(1);
  await waitFor(()=>expect(review).toBeEnabled());
  fireEvent.click(review);
  expect(await screen.findByRole("button",{name:"Save skill"})).toBeEnabled();
  expect(imports).toBe(2);
  const discuss = await screen.findByRole("button", { name: "Discuss review with Claude" });
  fireEvent.click(discuss);
  await waitFor(() => expect(field).toHaveValue("Please review the latest feedback and help me refine the draft."));
  expect(sent).toHaveLength(1);
  unmount();cache.clear();
});

// @covers FR-01.84
it.each([true,false])("reconciles a left-before-ack native submission only with its own client id (accepted=%s)", async accepted => {
  const workspace = { id:"01234567-2222-4333-8444-555555555555",directory:"/local/workspace",draft:"draft.json" as const };
  const source = ready.source;
  const current = {...empty,revision:1,workspace,source};
  let sent: string | undefined;
  const scope = creatorDraftScope(undefined,source);
  // A saved browser receipt may survive a page unload before the server's corresponding user item arrives.
  storeCreatorUnsent(scope,"Previously submitted message",1,true,"c-receipt",workspace.id);
  mockCreatorSocket(frame => { sent=frame.clientId; },()=>accepted ?
    [{kind:"user",id:"history",clientId:"c-receipt",text:"Previously submitted message",ts:0}] :
    [{kind:"user",id:"other",clientId:"c-other",text:"Previously submitted message",ts:0}]);
  vi.stubGlobal("fetch",vi.fn(async (url:string,init?:RequestInit) => {
    const q=JSON.parse(String(init?.body??"{}"));
    if (url.endsWith("/chat")) return Response.json({id:"creator-test",draft:current});
    if (url.endsWith("/summary")) return Response.json({summary:null,revision:1});
    if (url.endsWith("/skill-creator")) return Response.json(q.action==="inspect"?{problems:[]}:current);
    return Response.json({rev:7,name:"Studio planner",status:"active"});
  }));
  const {cache,unmount}=mount();
  fireEvent.click(await screen.findByRole("button",{name:/Resume skill conversation/}));
  const field=await screen.findByLabelText("Message Claude");
  if (accepted) {
    // The controlled field commits before its parent persistence effect.
    await waitFor(() => {
      expect(field).toHaveValue("");
      expect(readCreatorUnsent(scope).text).toBe("");
    });
  } else {
    expect(field).toHaveValue("Previously submitted message");
    expect(await screen.findByText(/connection was lost before Claude confirmed/)).toBeVisible();
    expect(readCreatorUnsent(scope).clientId).toBe("c-receipt");
  }
  expect(sent).toBeUndefined();
  unmount();cache.clear();
});

// @covers FR-01.84
it("keeps the submitted native client id when leaving before the acknowledgement, then clears the accepted text on reopen", async () => {
  const workspace = { id:"01234567-2222-4333-8444-555555555555",directory:"/local/workspace",draft:"draft.json" as const };
  let current: Record<string,unknown> = empty;
  const sent: string[] = [];
  const scope = creatorDraftScope(undefined,ready.source);
  mockCreatorSocket(frame => sent.push(frame.clientId!), undefined, true);
  vi.stubGlobal("fetch",vi.fn(async (url:string,init?:RequestInit) => {
    const q=JSON.parse(String(init?.body??"{}"));
    if (url.endsWith("/chat")) {
      current={...empty,revision:1,workspace,source:ready.source};
      return Response.json({id:"creator-test",draft:current});
    }
    if (url.endsWith("/summary")) return Response.json({summary:null,revision:1});
    if (url.endsWith("/skill-creator")) return Response.json(q.action==="inspect"?{problems:[]}:current);
    return Response.json({rev:7,name:"Studio planner",status:"active"});
  }));
  const {cache,unmount}=mount();
  await openCreator();
  const field=await screen.findByLabelText("Message Claude");
  changeMenuOrInput(field,{target:{value:"Keep this one accepted message."}});
  await waitFor(()=>expect(screen.getByRole("button",{name:"Send"})).toBeEnabled());
  fireEvent.click(screen.getByRole("button",{name:"Send"}));
  await waitFor(()=>expect(readCreatorUnsent(scope)).toMatchObject({text:"Keep this one accepted message.",clientId:sent[0],workspaceId:workspace.id,submitted:true}));
  expect(field).toHaveValue("Keep this one accepted message.");
  await screen.findByRole("button",{name:"Stop"});
  fireEvent.click(screen.getByRole("button",{name:"Back"}));
  await waitFor(()=>expect(screen.queryByLabelText("Message Claude")).toBeNull());
  // Back may return to the selection before the parent has observed native activity.
  if (screen.queryByTestId("learning-skill")) fireEvent.click(screen.getByRole("button", {name:"Cancel"}));
  fireEvent.click(await screen.findByRole("button",{name:"Resume skill conversation"}));
  const reopened=await screen.findByLabelText("Message Claude");
  await waitFor(()=>expect(reopened).toHaveValue(""));
  await waitFor(()=>expect(readCreatorUnsent(scope).text).toBe(""));
  expect(sent).toHaveLength(1);
  unmount();cache.clear();
});

it("keeps the failed audit draft and retries preparation directly", async()=>{
  const workspace={id:"01234567-2222-4333-8444-555555555555",directory:"/local/workspace",draft:"draft.json" as const};
  const current={...empty,revision:1,workspace,source:ready.source};
  let imports=0;
  mockCreatorSocket(()=>{throw Error("No message expected");});
  vi.stubGlobal("fetch",vi.fn(async(url:string,init?:RequestInit)=>{
    const request=JSON.parse(String(init?.body??"{}"));
    if(url.endsWith("/chat"))return Response.json({id:"creator-test",draft:current});
    if(url.endsWith("/summary"))return Response.json({summary:null,revision:1,reviewing:false});
    if(!url.endsWith("/skill-creator"))return Response.json({rev:7,name:"Studio planner",status:"active"});
    if(request.action==="import"){
      if(++imports===1)return Response.json({error:"failed",reason:"creator-audit-failed"},{status:502});
      return Response.json({...current,revision:2,ready:true,plan,audit:"Reviewed"});
    }
    return Response.json(current);
  }));
  const {cache,unmount}=mount();
  await openCreator();
  fireEvent.click(await screen.findByRole("button",{name:"Prepare skill"}));
  expect(await screen.findByText(/The skill audit could not finish. Your draft is kept/)).toBeVisible();
  const retry=screen.getByRole("button",{name:"Prepare again"});
  await waitFor(()=>expect(retry).toBeEnabled());
  fireEvent.click(retry);
  expect(await screen.findByRole("button",{name:"Save skill"})).toBeVisible();
  expect(imports).toBe(2);
  unmount();cache.clear();
});


// @covers FR-01.84
it("saves and activates a checked learning skill on one explicit confirmation", async () => {
  const workspace = { id:"01234567-2222-4333-8444-555555555555", directory:"/local/workspace", draft:"draft.json" as const };
  const current = { ...ready, workspace, creatorPrepareVersion:1 };
  const requests: DraftRequest[] = [];
  mockCreatorSocket(() => undefined);
  vi.stubGlobal("fetch", vi.fn(async (url:string, init?:RequestInit) => {
    const request = JSON.parse(String(init?.body ?? "{}"));
    if (url.endsWith("/chat")) return Response.json({id:"creator-test",draft:current});
    if (url.endsWith("/summary")) return Response.json({summary:null,revision:1,reviewing:false});
    if (!url.endsWith("/skill-creator")) return Response.json({rev:7,name:"Studio planner",status:"active"});
    if (request.action === "inspect") return Response.json({problems:[]});
    if (request.action === "listDrafts") return Response.json({drafts:[]});
    requests.push(request);
    if (request.action === "saveAndActivate") return Response.json({...saved,creatorPrepareVersion:1});
    return Response.json(current);
  }));
  const {activated,cache,unmount}=mount();
  await openCreator();
  const action=await screen.findByRole("button",{name:"Save and use skill"});
  await waitFor(()=>expect(action).toBeEnabled());
  fireEvent.click(action);
  expect(await screen.findByRole("dialog",{name:"Save and use this skill for Studio planner?"})).toBeVisible();
  fireEvent.click(screen.getByRole("button",{name:"Cancel"}));
  expect(requests.filter(x=>x.action!=="read")).toEqual([]);
  fireEvent.click(action);
  fireEvent.click(screen.getAllByRole("button",{name:"Save and use skill"}).at(-1)!);
  await waitFor(()=>expect(activated).toHaveBeenCalledOnce());
  expect(requests.filter(x=>x.action!=="read")).toEqual([{action:"saveAndActivate",revision:1,assistantRevision:7}]);
  unmount();cache.clear();
});


// @covers FR-01.84
it("shows the reported preparation phase and returns to review only when preparation completes", async () => {
  const workspace = { id:"01234567-2222-4333-8444-555555555555", directory:"/local/workspace", draft:"draft.json" as const };
  let current: Record<string, unknown> & {revision:number} = {...empty,revision:1,workspace,source:ready.source,creatorPrepareVersion:1};
  let reviewing=false;
  let release!: () => void;
  const gate=new Promise<void>(resolve=>{release=resolve;});
  mockCreatorSocket(()=>undefined);
  vi.stubGlobal("fetch",vi.fn(async (url:string, init?:RequestInit)=>{
    const request=JSON.parse(String(init?.body??"{}"));
    if(url.endsWith("/chat"))return Response.json({id:"creator-test",draft:current});
    if(url.endsWith("/summary"))return Response.json({summary:null,revision:current.revision,reviewing,...(reviewing?{preparePhase:"auditing"}:{})});
    if(!url.endsWith("/skill-creator"))return Response.json({rev:7,name:"Studio planner",status:"active"});
    if(request.action==="inspect")return Response.json({problems:[]});
    if(request.action==="listDrafts")return Response.json({drafts:[]});
    if(request.action==="import"){
      reviewing=true;
      await gate;
      reviewing=false;
      current={...current,...ready,revision:2};
    }
    return Response.json(current);
  }));
  const {cache,unmount}=mount();await openCreator();
  const prepare=await screen.findByRole("button",{name:"Prepare skill"});
  await waitFor(()=>expect(prepare).toBeEnabled());
  fireEvent.click(prepare);
  try {
    await waitFor(()=>expect(screen.getAllByText("Reviewing instructions").length).toBeGreaterThan(0),{timeout:6000});
    expect(screen.queryByRole("button",{name:"Save and use skill"})).toBeNull();
    expect(screen.getByText(/You can leave and return while preparation continues/)).toBeVisible();
  } finally { release(); }
  expect(await screen.findByRole("button",{name:"Save and use skill"})).toBeEnabled();
  await waitFor(()=>expect(screen.queryByText("Reviewing instructions")).toBeNull());
  unmount();cache.clear();
});
// @covers FR-01.84
it("recovers a saved inactive version and retries only activation after explicit confirmation", async () => {
  const workspace = { id:"01234567-2222-4333-8444-555555555555", directory:"/local/workspace", draft:"draft.json" as const };
  const checked = {...ready,workspace,creatorPrepareVersion:1};
  const inactive = {...saved,creatorPrepareVersion:1};
  let current:Record<string,unknown> = checked;
  const writes:DraftRequest[]=[];
  mockCreatorSocket(()=>undefined);
  vi.stubGlobal("fetch",vi.fn(async(url:string,init?:RequestInit)=>{
    const req=JSON.parse(String(init?.body??"{}"));
    if(url.endsWith("/chat"))return Response.json({id:"creator-test",draft:current});
    if(url.endsWith("/summary"))return Response.json({summary:null,revision:current.revision,reviewing:false});
    if(!url.endsWith("/skill-creator"))return Response.json({rev:7,name:"Studio planner",status:"active"});
    if(req.action==="inspect")return Response.json({problems:[]});
    if(req.action==="listDrafts")return Response.json({drafts:[]});
    if(req.action==="saveAndActivate"){
      writes.push(req);current=inactive;
      return Response.json({error:"leadwright_failed",reason:"creator-saved-inactive"},{status:502});
    }
    if(req.action==="activate")writes.push(req);
    return Response.json(current);
  }));
  const {activated,cache,unmount}=mount();await openCreator();
  const action=await screen.findByRole("button",{name:"Save and use skill"});
  await waitFor(()=>expect(action).toBeEnabled());fireEvent.click(action);
  fireEvent.click(screen.getAllByRole("button",{name:"Save and use skill"}).at(-1)!);
  expect(await screen.findByText(/revised skill was saved but could not be activated/)).toBeVisible();
  expect(writes).toHaveLength(1);expect(activated).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"Check again"}));
  const retry=await screen.findByRole("button",{name:"Use skill"});
  await waitFor(()=>expect(retry).toBeEnabled());expect(writes).toHaveLength(1);
  fireEvent.click(retry);
  fireEvent.click(screen.getAllByRole("button",{name:"Use skill"}).at(-1)!);
  await waitFor(()=>expect(activated).toHaveBeenCalledOnce());
  expect(writes).toEqual([{action:"saveAndActivate",revision:1,assistantRevision:7},{action:"activate",revision:2,assistantRevision:7}]);
  unmount();cache.clear();
});
