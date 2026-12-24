/*
 * AssistantSkillMd.test.tsx — editing an assistant's SKILL.md (FR-01.81):
 * plain text with nothing rewritten, review before save, the result of the
 * save, and the learnings beside the editor.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";

import { FILE, HASH, LEARNINGS, fakeApi, json, openEditor, savedView, surface } from "./AssistantSkillMd.testkit";
import { toSurfaceText } from "../../../lib/rawTextFidelity";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
});

const edit = (el: HTMLTextAreaElement) => fireEvent.change(el, { target: { value: el.value.replace("Content planner\n", "Weekly planner\n") } });

describe("AssistantSkillMd", () => {
  // @covers FR-01.81
  it("shows the whole file as plain text and cannot save it unchanged, also after an edit is taken back", async () => {
    const api = fakeApi();
    const user = await openEditor();
    const el = await surface();
    expect(el.value).toBe(toSurfaceText(FILE));
    expect(el).toHaveAttribute("spellcheck", "false");
    expect(el).toHaveAttribute("autocapitalize", "off");
    expect(screen.queryByTestId("md-editor-surface")).toBeNull();
    expect(screen.getByTestId("md-editor-uncommitted-note")).toHaveTextContent("Leadwright saves a private backup before writing changes");
    expect(screen.queryByTestId("md-editor-warn")).toBeNull();
    await user.click(screen.getByTestId("md-editor-review"));
    expect(screen.getByTestId("markdown-diff-summary")).toHaveTextContent("No changes");
    expect(screen.getByTestId("md-editor-save")).toBeDisabled();
    await user.click(screen.getByTestId("md-editor-back"));
    const shown = (await surface()).value;
    edit(screen.getByTestId("md-editor-raw") as HTMLTextAreaElement);
    fireEvent.change(screen.getByTestId("md-editor-raw"), { target: { value: shown } });
    await user.click(screen.getByTestId("md-editor-review"));
    expect(screen.getByTestId("md-editor-save")).toBeDisabled();
    expect(api.writes).toHaveLength(0);
  });

  // @covers FR-01.81
  it("saves the loaded bytes with only the edited line changed, and shows warnings, findings and the uncommitted note", async () => {
    const view = savedView({
      warnings: [
        { code: "permission-keys-changed", message: "m1", keys: ["allowed-tools"], assistants: [] },
        { code: "skill-shared", message: "m2", keys: [], assistants: ["writer"] },
        { code: "something-new", message: "A newer warning.", keys: [], assistants: [] },
      ],
      check: { ran: true, reason: null, findings: [{ limit: "body-max-lines", kind: "hard", detail: "600 lines" }], underControl: false, changedSinceControl: false, superseded: false },
    });
    const api = fakeApi({ write: () => json(view) });
    const user = await openEditor();
    edit(await surface());
    await user.click(screen.getByTestId("md-editor-review"));
    expect(screen.getByTestId("markdown-diff-summary")).toHaveTextContent("+1 / -1 lines");
    await user.click(screen.getByTestId("md-editor-save"));

    const saved = await screen.findByTestId("skill-saved");
    expect(api.writes).toEqual([{ skill: "planner", hash: HASH, text: FILE.replace("Content planner\r\n", "Weekly planner\r\n") }]);
    expect(screen.queryByTestId("markdown-editor-modal")).toBeNull();
    expect(window.sessionStorage).toHaveLength(0);
    expect(saved).toHaveTextContent("The skill file was saved.");
    expect(saved).toHaveTextContent("allowed-tools");
    expect(saved).toHaveTextContent("also the skill of writer");
    expect(saved).toHaveTextContent("A newer warning.");
    expect(saved).toHaveTextContent("body-max-lines: 600 lines");
    expect(saved).toHaveTextContent("not under control");
    expect(saved).toHaveTextContent("Nothing was committed");
    await user.click(screen.getByTestId("skill-saved-dismiss"));
    expect(screen.queryByTestId("skill-saved")).toBeNull();
  });

  // @covers FR-01.81
  it.each([
    ["a check that did not run", () => json(savedView({ check: { ran: false, reason: "skill-check-timeout", findings: [], underControl: null, changedSinceControl: null, superseded: false } })), "did not run: it took longer"],
    ["a failed audit line", () => json({ error: "leadwright_failed", applied: true, outcomeUnknown: false }, 502), "was saved, but Leadwright could not write its audit line"],
  ])("reports %s as a done save", async (_name, write, expected) => {
    fakeApi({ write });
    const user = await openEditor();
    edit(await surface());
    await user.click(screen.getByTestId("md-editor-review"));
    await user.click(screen.getByTestId("md-editor-save"));
    expect(await screen.findByTestId("skill-saved")).toHaveTextContent(expected);
  });

  // @covers FR-01.81
  it("an answer that never arrives counts as saved only when the file now holds the sent text", async () => {
    let onDisk = FILE;
    const skill = () => json({ skill: "planner", text: onDisk, hash: HASH });
    const api = fakeApi({ skill, write: () => json({ error: "leadwright_transport_failed", outcomeUnknown: true }, 502) });
    const user = await openEditor();
    edit(await surface());
    await user.click(screen.getByTestId("md-editor-review"));
    await user.click(screen.getByTestId("md-editor-save"));
    expect(await screen.findByTestId("md-editor-save-error")).toHaveTextContent("does not show your text");
    onDisk = FILE.replace("Content planner\r\n", "Weekly planner\r\n");
    await user.click(screen.getByTestId("md-editor-save"));
    expect(await screen.findByTestId("skill-saved")).toHaveTextContent("The file holds your text");
    expect(api.writes).toHaveLength(2);
  });

  // @covers FR-01.81
  it.each([
    [{ error: "validation", reason: "skill-frontmatter-invalid", message: "the frontmatter is not valid YAML (BAD_INDENT at line 3)" }, 422, "line 3"],
    [{ error: "validation", reason: "skill-name-changed", message: "the name changed" }, 422, "name line in the header must stay"],
    [{ error: "denied", reason: "skill-md-linked" }, 403, "is a link to another file"],
    [{ error: "denied" }, 403, "operator secret"],
    [{ error: "skill_changed" }, 409, "another skill by now"],
    [{ error: "busy" }, 409, "busy with another change"],
  ])("a refusal (%o) says why in a sentence and keeps the draft", async (body, status, expected) => {
    fakeApi({ write: () => json(body, status) });
    const user = await openEditor();
    edit(await surface());
    await user.click(screen.getByTestId("md-editor-review"));
    await user.click(screen.getByTestId("md-editor-save"));
    const banner = await screen.findByTestId("md-editor-save-error");
    expect(banner).toHaveTextContent("Not saved:");
    expect(banner).toHaveTextContent(expected);
    await user.click(screen.getByTestId("md-editor-back"));
    expect((await surface()).value).toContain("Weekly planner");
  });

  // @covers FR-01.81
  it("a file changed underneath: nothing is overwritten, the draft stays, can be copied and put back, and the next save uses the new version", async () => {
    const current = { hash: "c".repeat(64), text: FILE.replace("end.\r\n", "end, changed elsewhere.\r\n") };
    let first = true;
    const api = fakeApi({
      write: () => {
        if (!first) return json(savedView());
        first = false;
        return json({ error: "conflict", current }, 412);
      },
    });
    const user = await openEditor();
    const copy = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText: copy }, configurable: true });
    edit(await surface());
    await user.click(screen.getByTestId("md-editor-review"));
    await user.click(screen.getByTestId("md-editor-save"));

    expect(await screen.findByTestId("md-editor-conflict")).toHaveTextContent("nothing was saved");
    expect((await surface()).value).toContain("Weekly planner");
    await user.click(screen.getByTestId("md-editor-draft-copy"));
    await waitFor(() => expect(copy).toHaveBeenCalledWith(FILE.replace("Content planner\r\n", "Weekly planner\r\n")));

    await user.click(screen.getByTestId("md-editor-reload"));
    expect((await surface()).value).toBe(toSurfaceText(current.text));
    await user.click(screen.getByTestId("md-editor-draft-restore"));
    expect((await surface()).value).toContain("Weekly planner");
    await user.click(screen.getByTestId("md-editor-review"));
    // The diff is against the CURRENT file: it shows that the draft takes the other change back.
    expect(screen.getByTestId("markdown-diff")).toHaveTextContent("changed elsewhere");
    await user.click(screen.getByTestId("md-editor-save"));
    await screen.findByTestId("skill-saved");
    expect(api.writes[1].hash).toBe(current.hash);
  });

  // @covers FR-01.81
  it("the draft stays copyable when a conflict carries no current file and reading it again fails", async () => {
    let reads = 0;
    fakeApi({
      skill: () => (++reads === 1 ? json({ skill: "planner", text: FILE, hash: HASH }) : json({ error: "leadwright_transport_failed" }, 502)),
      write: () => json({ error: "conflict" }, 412),
    });
    const user = await openEditor();
    edit(await surface());
    await user.click(screen.getByTestId("md-editor-review"));
    await user.click(screen.getByTestId("md-editor-save"));
    await user.click(await screen.findByTestId("md-editor-reload"));
    expect(await screen.findByTestId("md-editor-load-error")).toBeTruthy();
    expect(screen.getByTestId("md-editor-draft-copy")).toBeTruthy();
    expect(screen.queryByTestId("md-editor-draft-restore")).toBeNull();
  });

  // @covers FR-01.81
  it("a draft survives the page going away under the editor and is offered back; closing on purpose drops it", async () => {
    fakeApi();
    await openEditor();
    edit(await surface());
    cleanup(); // the page unmounts without Cancel (back navigation, reload)
    const user = await openEditor();
    expect((await surface()).value).toBe(toSurfaceText(FILE));
    await user.click(await screen.findByTestId("md-editor-draft-restore"));
    expect((await surface()).value).toContain("Weekly planner");
    await user.click(screen.getByTestId("md-editor-cancel"));
    await user.click(screen.getByRole("button", { name: "Discard" }));
    await user.click(screen.getByTestId("assistant-skillmd-edit"));
    await surface();
    expect(screen.queryByTestId("md-editor-draft-bar")).toBeNull();
  });

  // @covers FR-01.81
  it("a gateway error without the server's answer is checked against the file, not reported as refused", async () => {
    let onDisk = FILE;
    fakeApi({
      skill: () => json({ skill: "planner", text: onDisk, hash: HASH }),
      write: () => {
        onDisk = FILE.replace("Content planner\r\n", "Weekly planner\r\n");
        return new Response("<html>bad gateway</html>", { status: 504 });
      },
    });
    const user = await openEditor();
    edit(await surface());
    await user.click(screen.getByTestId("md-editor-review"));
    await user.click(screen.getByTestId("md-editor-save"));
    expect(await screen.findByTestId("skill-saved")).toHaveTextContent("The file holds your text");
  });

  // @covers FR-01.81
  it("Escape keeps unsaved changes and Cancel asks before discarding them", async () => {
    fakeApi();
    const user = await openEditor();
    edit(await surface());
    await user.keyboard("{Escape}");
    expect(screen.getByTestId("markdown-editor-modal")).toBeTruthy();
    const unload = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(true);
    await user.click(screen.getByTestId("md-editor-cancel"));
    await user.click(screen.getByRole("button", { name: "Keep editing" }));
    expect((await surface()).value).toContain("Weekly planner");
    await user.click(screen.getByTestId("md-editor-cancel"));
    await user.click(screen.getByRole("button", { name: "Discard" }));
    expect(screen.queryByTestId("markdown-editor-modal")).toBeNull();
  });

  // @covers FR-01.81
  it("lists the learnings that are not folded yet beside the editor, with copy and nothing to change", async () => {
    fakeApi();
    const user = await openEditor();
    const copy = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText: copy }, configurable: true });
    const line = await screen.findByTestId("skill-learning-line");
    expect(screen.getAllByTestId("skill-learning-line")).toHaveLength(1);
    expect(line).toHaveTextContent(LEARNINGS.lines[1].text);
    expect(line.querySelectorAll("input,textarea")).toHaveLength(0);
    await user.click(screen.getByTestId("skill-learning-copy"));
    await waitFor(() => expect(copy).toHaveBeenCalledWith(LEARNINGS.lines[1].text));
  });

  // @covers FR-01.81
  it("a failed learnings read leaves the editor usable", async () => {
    fakeApi({ learnings: () => json({ error: "leadwright_not_configured" }, 503) });
    await openEditor();
    expect(await screen.findByTestId("skill-learnings-error")).toHaveTextContent("not configured");
    expect((await surface()).value).not.toBe("");
  });

  // @covers FR-01.81
  it.each([
    [() => json({ skill: "planner", text: "x", hash: null }), "update Leadwright"],
    [() => json({ error: "not_found", reason: "skill-not-found" }, 404), "has no SKILL.md"],
  ])("opens with a sentence when the file cannot be edited", async (skill, expected) => {
    fakeApi({ skill });
    await openEditor();
    expect(await screen.findByTestId("md-editor-load-error")).toHaveTextContent(expected);
  });
});
