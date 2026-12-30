// @covers FR-01.87
import { test, expect } from "@playwright/test";
import { exerciseReviewMenus } from "../helpers/reviewMenus";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { guardedLeadsRoot, removeLeadsPath } from "../helpers/leads-home-guard";
import { LEADWRIGHT_STATE_FILE, leadwrightStateJson } from "../helpers/leadwright-state";
import type { WorkSnapshot } from "../../src/lib/workApi";

const root = guardedLeadsRoot();
const at = "2026-12-28T08:00:00Z";
const version = (number: number) => ({
  kind: "file" as const,
  sha256: String(number).repeat(64),
  bytes: 2400 + number,
});
const rules = [
  {
    reviewer: "designer",
    scope: "extensions" as const,
    values: ["svg", "png"],
    brief: "Check layout and legibility at the intended size.",
  },
];
const work: WorkSnapshot = {
  rev: 5,
  truncated: false,
  reviewRules: rules,
  assignments: [
    {
      id: "a1",
      owner: "marketing",
      assignee: "content",
      brief: "Prepare the event card for internal use.",
      status: "returned",
      at,
      messages: 8,
      corrections: 2,
      attempts: 0,
      progress: "Third version returned for review.",
      outputId: "v3",
    },
    {
      id: "a2",
      owner: "content",
      assignee: "designer",
      parent: "a1",
      brief: "Review the version’s visual hierarchy.",
      taskId: "8d3f0c2a-1b4e-4c5d-9e8f-0a1b2c3d4e5f",
      status: "closed",
      at,
      messages: 6,
      corrections: 1,
      attempts: 0,
      outputId: "v3",
    },
    {
      id: "a3",
      owner: "marketing",
      assignee: "research",
      brief: "Check the event venue and accessibility details in parallel.",
      status: "working",
      at,
      messages: 2,
      corrections: 0,
      attempts: 0,
    },
    {
      id: "a4",
      owner: "marketing",
      assignee: "content",
      brief: "Prepare the optional social announcement for a later week.",
      status: "blocked",
      at,
      messages: 30,
      corrections: 2,
      attempts: 3,
      progress: "Needs your help before continuing.",
    },
  ],
  outputs: [
    {
      id: "v1",
      groupId: "card",
      versionNumber: 1,
      output: {
        assistant: "marketing",
        name: "Open Studio · Event card",
        at,
        status: "proposed",
        version: version(1),
      },
      integrity: "changed",
      blocked: ["superseded"],
      reviews: [
        {
          id: "r1",
          reviewer: "designer",
          required: true,
          brief: rules[0].brief,
          status: "changes",
          at,
          feedback: "Text contrast was too low. Increase contrast.",
        },
      ],
    },
    {
      id: "v2",
      groupId: "card",
      versionNumber: 2,
      supersedes: "v1",
      output: {
        assistant: "marketing",
        name: "Open Studio · Event card",
        at,
        status: "proposed",
        version: version(2),
      },
      integrity: "changed",
      blocked: ["superseded"],
      reviews: [
        {
          id: "r2",
          reviewer: "designer",
          required: true,
          brief: rules[0].brief,
          status: "passed",
          at,
          feedback: "Contrast passed. The title needs more visual weight.",
        },
      ],
    },
    {
      id: "v3",
      groupId: "card",
      versionNumber: 3,
      supersedes: "v2",
      output: {
        assistant: "marketing",
        name: "Open Studio · Event card",
        at,
        status: "proposed",
        version: version(3),
      },
      integrity: "current",
      blocked: [],
      reviews: [
        {
          id: "r3",
          reviewer: "designer",
          required: true,
          brief: rules[0].brief,
          status: "passed",
          at,
          feedback: "Title and time are legible at 390 and 1440 pixels.",
        },
        {
          id: "r4",
          reviewer: "research",
          required: false,
          brief: "Confirm venue wording.",
          status: "passed",
          at,
          feedback: "The wording matches the brief.",
        },
      ],
      next: "you",
      itemId: "approval-3",
    },
  ],
};
for (const [width, height, touch] of [
  [390, 844, true],
  [820, 1180, true],
  [1180, 820, true],
  [1440, 900, false],
] as const) {
  test.describe(`Work and reviews ${width}`, () => {
    test.use({ viewport: { width, height }, hasTouch: touch, isMobile: width === 390 });
    test.beforeEach(() => {
      removeLeadsPath(root);
      mkdirSync(root, { recursive: true });
      writeFileSync(
        path.join(root, LEADWRIGHT_STATE_FILE),
        leadwrightStateJson({
          marketing: { name: "Marketing Lead", stage: "proposes" },
          content: { name: "Content Creator", reports_to: "marketing", stage: "acts" },
          designer: { name: "UX/UI Designer", reports_to: "marketing", stage: "proposes" },
          research: {
            name: "Research and Accessibility Specialist with a long display name",
            reports_to: "marketing",
            stage: "proposes",
          },
        }),
      );
    });
    test.afterEach(() => removeLeadsPath(root));
    test("shows version history and parallel work, keeps stale rules draft, renders failure and recovery", async ({
      page,
    }, info) => {
      let mode: "ready" | "error" | "empty" | "planned" | "starting" = "ready";
      let called: unknown;
      let planEnabled = false;
      let planSaved: unknown;
      let sharedSaved: unknown;
      await page.route("**/api/org/leads/marketing/**", (route) => {
        const endpoint = new URL(route.request().url()).pathname;
        if (endpoint.endsWith("/work") && (mode === "planned" || mode === "starting")) {
          const plan = [
            { assistant: "content", capability: "draft", role: "create", scope: "all", values: [] },
            { assistant: "you", capability: "operator-decision", role: "final", scope: "all", values: [] },
          ];
          return route.fulfill({
            json: {
              ...work,
              assignments: [],
              outputs: [],
              workPlan: plan,
              capabilities: [
                {
                  assistant: "content",
                  skill: "content",
                  capabilities: [{ id: "draft", name: "Draft materials" }],
                },
                {
                  assistant: "you",
                  skill: "operator",
                  capabilities: [{ id: "operator-decision", name: "Final decision" }],
                },
              ],
              runs:
                mode === "starting"
                  ? [
                      {
                        id: "new-run",
                        owner: "marketing",
                        at,
                        brief: "Prepare next launch",
                        status: "open",
                        next: "content",
                        steps: plan.map((step) => ({ ...step, status: "pending" })),
                      },
                    ]
                  : [],
            },
          });
        }
        if (endpoint.endsWith("/work"))
          return mode === "error"
            ? route.fulfill({ status: 503, json: { error: "leadwright_failed" } })
            : route.fulfill({
                json:
                  mode === "empty"
                    ? { ...work, assignments: [], outputs: [] }
                    : planEnabled
                      ? {
                          ...work,
                          workPlan: [],
                          capabilities: [
                            {
                              assistant: "content",
                              skill: "content",
                              capabilities: [{ id: "draft", name: "Draft materials" }],
                            },
                            {
                              assistant: "designer",
                              skill: "design",
                              capabilities: [{ id: "inspect", name: "Inspect layout" }],
                            },
                            {
                              assistant: "you",
                              skill: "operator",
                              capabilities: [{ id: "operator-decision", name: "Final decision" }],
                            },
                          ],
                          runs: [
                            {
                              id: "run-v3",
                              owner: "marketing",
                              at,
                              brief: "Review the exact event card",
                              status: "open",
                              outputId: "v3",
                              next: "you",
                              steps: [
                                {
                                  assistant: "content",
                                  capability: "draft",
                                  role: "create",
                                  scope: "all",
                                  values: [],
                                  status: "done",
                                  outputId: "v3",
                                },
                                {
                                  assistant: "designer",
                                  capability: "inspect",
                                  role: "check",
                                  scope: "all",
                                  values: [],
                                  status: "done",
                                  reviewId: "r3",
                                },
                                {
                                  assistant: "you",
                                  capability: "operator-decision",
                                  role: "final",
                                  scope: "all",
                                  values: [],
                                  status: "waiting",
                                },
                              ],
                            },
                          ],
                        }
                      : work,
              });
        if (endpoint.endsWith("/work/plan")) {
          planSaved = route.request().postDataJSON();
          return route.fulfill({ status: 412, json: { error: "conflict" } });
        }
        if (endpoint.endsWith("/work/rules")) {
          called = route.request().postDataJSON();
          return route.fulfill({ status: 412, json: { error: "conflict" } });
        }
        if (endpoint.endsWith("/skill-references/save")) {
          sharedSaved = route.request().postDataJSON();
          return route.fulfill({ status: 412, json: { error: "conflict" } });
        }
        if (endpoint.endsWith("/skill-references"))
          return route.fulfill({
            json: {
              available: [
                { name: "writing-guide", sha256: "b".repeat(64) },
                { name: "accessibility-reference", sha256: "c".repeat(64) },
              ],
              assigned: [{ name: "writing-guide", sha256: "a".repeat(64), status: "changed" }],
              processOutline: ["Prepare the material", "Review the exact version", "Request final approval"],
              truncated: false,
              rev: 5,
            },
          });
        if (endpoint.endsWith("/skill-overview"))
          return route.fulfill({
            json: {
              skill: "marketing",
              baseline: "absent",
              capabilitiesExcerpt: false,
              intent: {
                purpose: "Prepare trustworthy event materials.",
                source: "written",
                confirmed: true,
                capabilities: [
                  { id: "CAP-1", text: "Coordinate content and review" },
                  { id: "CAP-2", text: "Check the complete event brief before final review" },
                ],
                scenarios: [],
                nonGoals: [],
              },
            },
          });
        if (endpoint.endsWith("/messages")) return route.fulfill({ json: { messages: [], total: 0 } });
        if (endpoint.endsWith("/learnings/list"))
          return route.fulfill({
            json: { lines: [], unfolded: 0, listHash: "0123456789abcdef", remind: false },
          });
        if (
          endpoint.endsWith("/skill/improve") ||
          endpoint.endsWith("/skill/evolve") ||
          endpoint.endsWith("/skill/consolidate")
        )
          return route.fulfill({ status: 503, json: { error: "unavailable" } });
        return route.fallback();
      });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto("/org/assistants/marketing");
    await page.getByRole("radio", { name: "Process", exact: true }).click();
      const panel = page.getByTestId("assistant-work-reviews");
      await expect(panel.getByText("Version 3 · File matches this version")).toBeVisible();
      await expect(
        panel.getByText("Research and Accessibility Specialist with a long display name").first(),
      ).toBeVisible();
      await expect(panel.getByText("Needs attention", { exact: true })).toBeVisible();
      expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      await page.screenshot({ path: info.outputPath("work-current.png"), animations: "disabled" });
      await expect(panel.getByText("Requested by Content Creator")).toBeVisible();
      await panel.getByRole("heading", { name: "Assignments" }).scrollIntoViewIfNeeded();
      await page.screenshot({ path: info.outputPath("work-parallel.png"), animations: "disabled" });
      await panel.getByText("Version history", {exact:true}).click();
      await panel.getByLabel("View version").selectOption("v1");
      await expect(panel.getByText("Changes requested", { exact: true })).toBeVisible();
      await expect(panel.getByRole("link", { name: "Review in Inbox" })).toHaveCount(0);
      await page.screenshot({ path: info.outputPath("work-old-version.png"), animations: "disabled" });
      await panel.getByRole("button", { name: "Configure process" }).click();
      await expect(panel.getByText("Suggested process")).toBeVisible();
      await page.screenshot({ path: info.outputPath("work-review-rules.png"), animations: "disabled" });
      await panel.getByRole("button", { name: "Edit review rules" }).click();
      const editor = page.getByTestId("review-rules-editor");
      await exerciseReviewMenus(page, info, touch);
      await editor.getByLabel("Review brief").fill("Check the revised visual brief.");
      await editor.getByRole("button", { name: "Save review rules" }).click();
      await expect(editor.getByRole("alert")).toContainText("Review rules changed");
      await expect(editor.getByLabel("Review brief")).toHaveValue("Check the revised visual brief.");
      expect(called).toMatchObject({
        rev: 5,
        reviewRules: [{ reviewer: "designer", brief: "Check the revised visual brief." }],
      });
      await page.screenshot({ path: info.outputPath("work-rules-conflict.png"), animations: "disabled" });
      await editor.getByRole("button", { name: "Cancel" }).click();
      await page.getByRole("radio", {name:"Settings",exact:true}).click();
      await page.getByTestId("settings-nav-skill").or(page.getByTestId("nav-row-skill")).click();
      await page.getByTestId("assistant-shared-skills-edit").click();
      const sharedEditor = page.getByTestId("shared-skills-editor");
      await expect(sharedEditor.getByText("Source changed", { exact: false })).toBeVisible();
      await sharedEditor.getByRole("button", { name: "Select current version" }).click();
      await sharedEditor.getByLabel("Add shared skill").selectOption("accessibility-reference");
      await sharedEditor.getByRole("button", { name: "Add reference" }).click();
      await page.screenshot({ path: info.outputPath("work-shared-skills.png"), animations: "disabled" });
      await sharedEditor.getByRole("button", { name: "Save shared skills" }).click();
      await expect(sharedEditor.getByRole("alert")).toContainText("assistant changed");
      expect(sharedSaved).toMatchObject({
        rev: 5,
        sharedSkills: [
          { name: "writing-guide", sha256: "b".repeat(64) },
          { name: "accessibility-reference", sha256: "c".repeat(64) },
        ],
      });
      await sharedEditor.getByRole("button", { name: "Cancel" }).click();
      planEnabled = true;
      await page.getByRole("radiogroup", {name:"Assistant sections"}).getByRole("radio",{name:"Process"}).click();
      await page.reload();
      await expect(panel.getByRole("button", { name: "Configure process" })).toBeVisible();
      await expect(panel.getByText("Review the exact event card")).toBeAttached();
      await expect(panel.getByText("Actual process")).toBeAttached();
      await page.screenshot({ path: info.outputPath("work-actual-process.png"), animations: "disabled" });
      await panel.getByText("Version history",{exact:true}).click();
      await panel.getByLabel("View version").selectOption("v1");
      await expect(panel.getByText("Review the exact event card")).toHaveCount(0);
      await panel.getByLabel("View version").selectOption("v3");
      await expect(panel.getByText("Review the exact event card")).toBeAttached();
      await panel.getByRole("button", { name: "Configure process" }).click();
      await panel.getByRole("button", { name: "Edit process" }).click();
      await panel.getByRole("button", { name: "Add step" }).scrollIntoViewIfNeeded();
      await page.screenshot({ path: info.outputPath("work-process-add-button.png"), animations: "disabled" });
      await panel.getByRole("button", { name: "Add step" }).click();
      await page.screenshot({ path: info.outputPath("work-process-add.png"), animations: "disabled" });
      await panel.getByLabel("Choose a step").selectOption({ label: "Content Creator · Draft materials" });
      await panel.getByRole("button", { name: "Add step" }).click();
      await panel.getByLabel("Choose a step").selectOption({ label: "You · Final decision" });
      await panel.getByRole("button", { name: "Add step" }).click();
      await panel.getByLabel("Choose a step").scrollIntoViewIfNeeded();
      await page.screenshot({
        path: info.outputPath("work-process-populated-choose.png"),
        animations: "disabled",
      });
      await panel
        .getByLabel("Choose a step")
        .selectOption(
          (await panel
            .getByLabel("Choose a step")
            .locator("optgroup[label=Check] option")
            .filter({ hasText: "UX/UI Designer · Inspect layout" })
            .getAttribute("value")) ?? "",
        );
      await expect(panel.getByRole("button", { name: "Save process" })).toBeEnabled();
      await panel.getByRole("button", { name: "Save process" }).scrollIntoViewIfNeeded();
      await page.screenshot({ path: info.outputPath("work-process.png"), animations: "disabled" });
      await panel.getByRole("button", { name: "Save process" }).click();
      await expect(panel.getByRole("alert")).toContainText("process changed");
      expect(planSaved).toMatchObject({
        rev: 5,
        workPlan: [
          { assistant: "content", role: "create" },
          { assistant: "designer", role: "check" },
          { assistant: "you", role: "final" },
        ],
      });
      mode = "error";
      await page.reload();
      await expect(page.getByText("Work and reviews could not be loaded.")).toBeVisible();
      await page.screenshot({ path: info.outputPath("work-error.png"), animations: "disabled" });
      await page.getByRole("radio", {name:"Settings",exact:true}).click();
      await expect(page.getByTestId("assistant-settings")).toBeVisible();
      await expect(page.getByTestId("settings-nav-skill").or(page.getByTestId("nav-row-skill"))).toBeVisible();
      await page.getByRole("radiogroup", {name:"Assistant sections"}).getByRole("radio",{name:"Process"}).click();
      mode = "empty";
      await page.getByTestId("assistant-process-section").getByRole("button", { name: "Try again", exact: true }).click();
      await expect(panel.getByText("No work has been recorded yet.")).toBeVisible();
      await page.screenshot({ path: info.outputPath("work-empty.png"), animations: "disabled" });
      mode = "planned";
      await page.reload();
      await expect(panel.getByText("Ready for work")).toBeVisible();
      await page.getByRole("radio",{name:"Settings",exact:true}).click();
      await page.getByTestId("settings-nav-skill").or(page.getByTestId("nav-row-skill")).click();
      await expect(page.getByText("Coordinate content and review")).toBeVisible();
      await page.getByRole("radiogroup", {name:"Assistant sections"}).getByRole("radio",{name:"Process"}).click();
      await page.screenshot({
        path: info.outputPath("work-planned-not-started.png"),
        animations: "disabled",
      });
      await panel.getByRole("button", { name: "View planned process" }).click();
      await expect(panel.getByText("Planned process")).toBeVisible();
      mode = "starting";
      await page.reload();
      await expect(panel.getByRole("heading",{name:"Prepare next launch"})).toBeVisible();
      await expect(panel.getByText("Work before submission")).toBeAttached();
      await expect(panel.getByText("No work has been recorded yet.")).toHaveCount(0);
      await page.screenshot({ path: info.outputPath("work-before-submission.png"), animations: "disabled" });
    });
  });
}
