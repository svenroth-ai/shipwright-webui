import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { view, stubFetch, posts, setup, renderPage } from "./AssistantPage.edit.fixtures";

vi.mock("../lib/orgApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/orgApi")>();
  return { ...actual, fetchOrgChart: vi.fn(), fetchLeadsRoster: vi.fn(), fetchLeadLearnings: vi.fn() };
});
vi.mock("../lib/learningsApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/learningsApi")>();
  return { ...actual, fetchLearningList: vi.fn(), reconcileLearnings: vi.fn().mockResolvedValue({ promoted: 0, pending: 0, tooLong: 0 }) };
});
vi.mock("../lib/assistantApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/assistantApi")>();
  return { ...actual, fetchAssistantPage: vi.fn(), fetchAssistantSkillText: vi.fn(), fetchAssistantControl: vi.fn(), fetchAssistantSkillOverview: vi.fn() };
});

vi.mock("../components/chat/ChatPane", () => ({
  ChatPane: ({ conversation, taskId, onUseSuggestion }: import("../components/chat/ChatPane").ChatPaneProps) =>
    <div data-testid="focus-native-pane" data-id={taskId} data-mode={conversation?.choices?.selection.mode}>
      <button onClick={()=>onUseSuggestion?.("Check plain language.")}>Use reply as focus</button>
    </div>,
}));

const ask = "POST /api/org/leads/planner/refine-focus";
const save = "POST /api/org/leads/planner/settings/focus";
const click = (name: string) => fireEvent.click(within(screen.getByTestId("learning-focus-dialog")).getByRole("button", { name }));

/** Opens the focus dialog on a saved focus, with a fresh session and no write made yet. */
async function openRefinableFocus() {
  setup(view({ watcherFocus: "Release notes" }));
  sessionStorage.clear();
  const calls = stubFetch({
    "GET /api/org/assistant-chats/options/planner": { status: 200, body: {models:["sonnet"],modes:["dontAsk","default"],defaultModel:"sonnet",defaultMode:"default"} },
    [save]: { status: 200, body: {} },
  });
  renderPage();
  fireEvent.click(await screen.findByRole("radio",{name:/^Learning(?: \(\d+ new\))?$/}));
  fireEvent.click(await screen.findByTestId("edit-focus"));
  return calls;
}
const backToFocus = () => fireEvent.click(screen.getByRole("button",{name:"Back to focus"}));
const typeFocus = (value: string) => fireEvent.change(screen.getByLabelText("New focus"),{target:{value}});

describe("Learning focus", () => {
  // @covers FR-01.71
  it("uses the shared permission policy and resumes the same idea without saving", async () => {
    const calls = await openRefinableFocus();
    click("Help me refine");
    const pane=await screen.findByTestId("focus-native-pane");
    const id=pane.getAttribute("data-id");
    expect(pane).toHaveAttribute("data-mode","default");
    backToFocus();
    expect(posts(calls)).toEqual([]);
    click("Help me refine");
    expect(await screen.findByTestId("focus-native-pane")).toHaveAttribute("data-id",id);
  });

  // @covers FR-01.71
  it("starts a new conversation for a changed focus text and resumes that one", async () => {
    const calls = await openRefinableFocus();
    click("Help me refine");
    const id=(await screen.findByTestId("focus-native-pane")).getAttribute("data-id");
    backToFocus();
    typeFocus("Check release dates");
    click("Help me refine");
    const changed = await screen.findByTestId("focus-native-pane");
    expect(changed).not.toHaveAttribute("data-id",id);
    const changedId=changed.getAttribute("data-id");
    expect(JSON.parse(sessionStorage.getItem("assistant-focus-conversation:planner")!))
      .toEqual({id:changedId,rev:4,text:"Check release dates"});
    expect(Object.keys(sessionStorage).some(key=>key.includes("Check release dates"))).toBe(false);
    backToFocus();
    click("Help me refine");
    expect(await screen.findByTestId("focus-native-pane")).toHaveAttribute("data-id",changedId);
    expect(posts(calls)).toEqual([]);
  });

  // @covers FR-01.71
  it("never saves a selected reply automatically", async () => {
    const calls = await openRefinableFocus();
    typeFocus("Check release dates");
    click("Help me refine");
    await screen.findByTestId("focus-native-pane");
    backToFocus();
    click("Help me refine");
    await screen.findByTestId("focus-native-pane");
    fireEvent.click(screen.getByRole("button",{name:"Use reply as focus"}));
    expect(await screen.findByLabelText("Suggested focus (editable)")).toHaveValue("Check plain language.");
    expect(posts(calls)).toEqual([]);
    click("Cancel");
    expect(posts(calls)).toEqual([]);
  });

  it("refines and edits a detailed learning focus without saving before explicit confirmation", async()=>{
    const focus={objective:"Improve UX",include:"Contrast",exclude:"Build policy",generalization:"Keep exceptions"};
    setup(view({watcherFocus:"Release notes",learningFocus:focus}));
    const suggested={...focus,include:"Contrast and mobile readability"};
    const calls=stubFetch({[ask]:{status:200,body:{question:"",draft:"",learningFocus:suggested,costUsd:0.01}},[save]:{status:200,body:{}}});
    renderPage();
    fireEvent.click(await screen.findByRole("radio",{name:/^Learning(?: \(\d+ new\))?$/}));
    fireEvent.click(await screen.findByTestId("edit-focus"));
    expect(screen.getByLabelText("Learning objective")).toHaveValue("Improve UX");
    click("Guided questions");click("Ask Claude");
    await waitFor(()=>expect(screen.getByLabelText("What to notice")).toHaveValue(suggested.include));
    expect(posts(calls)).toHaveLength(1);
    fireEvent.change(screen.getByLabelText("What to leave out"),{target:{value:"Generic build policy"}});
    click("Save focus");
    await waitFor(()=>expect(posts(calls)).toHaveLength(2));
    expect(posts(calls)[1].body).toMatchObject({rev:4,change:{learningFocus:{...suggested,exclude:"Generic build policy"}}});
  });

  // @covers FR-01.71
  it("sends only the explicit line and turns and saves an edited draft against the original revision", async () => {
    setup(view({ watcherFocus: "Release notes" }));
    let turns = 0;
    const calls = stubFetch({
      [ask]: () => ({ status: 200, body: ++turns === 1
        ? { question: "Which edits?", draft: "", costUsd: 0.02 }
        : { question: "", draft: "Notice clearer titles", costUsd: 0.01 } }),
      [save]: { status: 412, body: { error: "conflict" } },
    });
    renderPage();
    fireEvent.click(await screen.findByRole("radio",{name:/^Learning(?: \(\d+ new\))?$/}));
    fireEvent.click(await screen.findByTestId("edit-focus"));
    expect(posts(calls)).toEqual([]);
    click("Use guided questions");
    click("Ask Claude");
    fireEvent.change(await screen.findByLabelText("Which edits?"), { target: { value: "Titles" } });
    click("Send answer");
    const field = await screen.findByLabelText("Suggested focus (editable)");
    expect(field).toHaveValue("Notice clearer titles");
    expect(posts(calls).map(c => c.body)).toEqual([
      { text: "Release notes", turns: [] },
      { text: "Release notes", turns: [{ question: "Which edits?", answer: "Titles" }] },
    ]);
    fireEvent.change(field, { target: { value: "Notice shorter titles" } });
    click("Accept and save");
    expect(await screen.findByText(/This assistant changed/)).toBeVisible();
    expect(posts(calls)[2]?.body).toEqual({ rev: 4, change: { watcherFocus: "Notice shorter titles" } });
    expect(screen.getByTestId("assistant-edit-save")).toBeDisabled();
  });

  // @covers FR-01.71
  it("keeps manual edits available after a failed request and explains an unsupported runtime", async () => {
    setup();
    const calls = stubFetch({
      [ask]: { status: 503, body: { error: "refinement_unavailable" } },
      [save]: { status: 503, body: { error: "focus_update_required" } },
    });
    renderPage();
    fireEvent.click(await screen.findByRole("radio",{name:/^Learning(?: \(\d+ new\))?$/}));
    fireEvent.click(await screen.findByTestId("edit-focus"));
    click("Use guided questions");
    click("Ask Claude");
    expect(await screen.findByText(/Claude could not help/)).toBeVisible();
    fireEvent.change(screen.getByLabelText("New focus"), { target: { value: "Review dates" } });
    click("Save focus");
    expect(await screen.findByText(/Update Leadwright to save/)).toBeVisible();
    click("Cancel");
    await waitFor(() => expect(screen.queryByTestId("learning-focus-dialog")).toBeNull());
    expect(posts(calls)).toHaveLength(2);
  });

  // @covers FR-01.71
  it("cancels manual edits without a request", async () => {
    setup(view({ watcherFocus: "Release notes" }));
    const calls = stubFetch({});
    renderPage();
    fireEvent.click(await screen.findByRole("radio",{name:/^Learning(?: \(\d+ new\))?$/}));
    fireEvent.click(await screen.findByTestId("edit-focus"));
    fireEvent.change(screen.getByLabelText("New focus"), { target: { value: "" } });
    click("Cancel");
    expect(posts(calls)).toEqual([]);
    expect(screen.getByText("Release notes")).toBeVisible();
  });
});
