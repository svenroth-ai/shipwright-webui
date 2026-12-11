/*
 * The Inbox's sources, route-mocked for spec 118 (FR-01.38): one project with a
 * session question, a reminder, an expired parked entry, two assistant items, a
 * fold reminder and a failed mail.
 */
import type { Page } from "@playwright/test";

const SESSION = "5c1d7a90-1111-4111-8111-111111111111";
const DAY = "2026-12-08";
const AT = "2026-12-08T07:00:00Z";

const PROJECT = { id: "proj-a", name: "Harbour Tools", path: "C:/tmp/a", profile: "generic", status: "active", lastActive: AT, createdAt: AT };
const TASK = {
  taskId: "task-a",
  sessionUuid: SESSION,
  cwd: "C:/tmp",
  pluginDirs: [],
  title: "Export: add the yearly summary",
  projectId: "proj-a",
  state: "idle",
  createdAt: AT,
  launchedAt: AT,
  inbox: { pendingToolUseIds: [], dismissedToolUseIds: [], lastProcessedByteOffset: 0 },
};

const item = (over: Record<string, unknown>) => ({
  rev: 1,
  assistantId: "writer",
  assistantName: "Release writer",
  at: AT,
  reason: null,
  outputName: null,
  sessionTaskId: "task-a",
  messageText: null,
  messageToName: null,
  work: null,
  decidedBy: null,
  consentText: null,
  watcher: null,
  ...over,
});

const reminder = (over: Record<string, unknown>) => ({ why: null, decided: null, open: null, command: null, links: [], severity: null, ...over });

/** Read both boxes and the list offset from the same layout frame. */
export async function inboxPanelGeometry(page: Page) {
  return page.getByTestId("inbox-list-column").evaluate((list) => {
    const panel = document.querySelector('[data-testid="inbox-detail-panel"]')!.getBoundingClientRect();
    const listBox = list.getBoundingClientRect();
    const scrollTop = list.parentElement!.scrollTop;
    // The panel sits beside the scrollport, not inside the scrolling content.
    return {
      topDelta: Math.abs(panel.top - (listBox.top + scrollTop)),
      panelLeft: panel.left, panelRight: panel.right, listRight: listBox.right, scrollTop,
    };
  });
}

/** Mocks every source of the Inbox; returns the decisions the page sent. */
export async function mockInbox(page: Page): Promise<string[]> {
  const sent: string[] = [];
  await page.route("**/api/projects", (r) => r.fulfill({ json: { data: [PROJECT] } }));
  await page.route("**/api/external/tasks*", (r) => r.fulfill({ json: { tasks: [TASK] } }));
  await page.route("**/api/external/inbox", (r) =>
    r.fulfill({
      json: {
        items: [
          { kind: "text_question", taskId: "task-a", sessionUuid: SESSION, taskTitle: TASK.title, questionId: "q-a", questionText: "Should the summary count refunded orders as well?", bestEffort: true },
        ],
      },
    }),
  );
  await page.route("**/api/triage/counts", (r) => r.fulfill({ json: { counts: {}, total: 0 } }));
  await page.route("**/api/reminders/**", (r) => {
    if (r.request().method() !== "GET") {
      sent.push(r.request().url());
      return r.fulfill({ json: { ok: true } });
    }
    return r.fulfill({
      json: {
        projects: [
          {
            projectId: "proj-a",
            state: "ok",
            contractVersion: 1,
            on: DAY,
            reminderCorruptLines: 0,
            triageError: null,
            items: [
              reminder({ kind: "reminder", id: "rem-b52e10", title: "Renew the signing certificate", due: DAY, why: "It expires at the end of the week.", command: "/shipwright-iterate renew" }),
              reminder({ kind: "triage", id: "trg-9c8d7e6f", title: "Revisit the slow nightly build", due: "2026-12-04" }),
            ],
          },
        ],
      },
    });
  });
  await page.route("**/api/org/assistant-items", (r) =>
    r.fulfill({
      json: {
        items: [
          item({ itemId: "item-1", kind: "output_approval", outputName: "Release notes, version 2" }),
          item({ itemId: "item-2", kind: "message", messageText: "The build is green, you can tag it.", messageToName: "Ops helper" }),
        ],
      },
    }),
  );
  await page.route("**/api/org/learning-fold-reminders", (r) => r.fulfill({ json: { reminders: [{ itemId: "fold-1", assistantId: "writer", assistantName: "Release writer" }] } }));
  await page.route("**/api/reminder-mail", (r) =>
    r.fulfill({ json: { settings: { enabled: true, checkInterval: "daily" }, status: { error: { recipient: "team@example.test", message: "The mail server did not accept the login." } } } }),
  );
  await page.route("**/api/org/items/**", (r) => {
    sent.push(r.request().url());
    return r.fulfill({ json: { id: "item-1", kind: "output_approval", state: "approved", result: "approved" } });
  });
  return sent;
}
