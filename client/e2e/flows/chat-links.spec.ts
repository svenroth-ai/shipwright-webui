/*
 * chat-links.spec.ts - web addresses in the chat (FR-01.86 unit 3a, E-4/E-5/R-11) in a real browser on the isolated
 * stack. The stand-in CLI answers "echo: <text>" to a text it does not know, so one message gives both the user's own
 * bubble and a reply of Claude carrying the same Markdown.
 *
 * Reproduction before the fix (recorded in this spec's first version, desktop, 22 December 2026): the user's bubble held
 * no <a> at all (plain text, colour rgb(242, 240, 236)); the reply rendered [weird](foo://bar) as <a href="" target="_blank">,
 * and "./x.md" and "#top" as <a> in the link colour (rgb(127, 220, 202)).
 */
import { test, expect } from "@playwright/test";

import { idle, say, serverBase, withChatTask } from "../helpers/chat-task";

const TEXT = "docs [the docs](https://example.com/a?x=1#f) bare https://example.org/b. next [weird](foo://bar) [rel](./x.md) [top](#top)";

test.describe("chat links", () => {
  // @covers FR-01.86
  test("addresses are links in both the user's message and the reply; other addresses are plain text", { tag: ["@FR-01.86"] }, async ({ page, request }) => {
    test.setTimeout(90_000);
    await withChatTask(request, "Links", true, async (taskId) => {
      await page.goto(`${serverBase()}/tasks/${taskId}`);
      await expect(page.getByTestId("chat-input")).toBeEnabled({ timeout: 15_000 });
      await say(page, TEXT);
      await expect(page.getByTestId("chat-text").first()).toContainText("echo", { timeout: 20_000 });
      await idle(page);
      const info = (scope: string) => page.locator(`${scope} a`).evaluateAll((els) => els.map((el) => ({ text: el.textContent, href: el.getAttribute("href"), target: el.getAttribute("target"), colour: getComputedStyle(el).color })));
      const user = await info('[data-testid="chat-user"]');
      const reply = await info('[data-testid="chat-text"]');
      expect(user.map((l) => l.href)).toEqual(["https://example.com/a?x=1#f", "https://example.org/b"]);
      expect(reply.map((l) => l.href)).toEqual(["https://example.com/a?x=1#f", "https://example.org/b"]);
      for (const l of [...user, ...reply]) expect(l.target).toBe("_blank");
      expect(user[0]!.colour).toBe(reply[0]!.colour); // one link colour in the bubble and in the reply
      await expect(page.locator('[data-testid="chat-text"] a[href=""], [data-testid="chat-text"] a[href="#top"], [data-testid="chat-text"] a[href="./x.md"]')).toHaveCount(0);
      await expect(page.getByTestId("chat-link-text")).toHaveText(["weird", "rel", "top"]);
    });
  });
});
