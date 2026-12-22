/*
 * Settings like the prototype (design check package B, FR-01.38), measured in a real browser at the four sizes the
 * owner reviews: 390 and 820 touch, 1180 touch, 1440 mouse. jsdom has no cascade, so the contrast, the dark active
 * row, the 720px card and the white phone fields are asserted here.
 */
import { test, expect, type Page } from "@playwright/test";
import { cleanupProject, seedProject } from "../helpers/fixtures";

const SIZES = [
  { w: 390, h: 844, touch: true },
  { w: 820, h: 1180, touch: true },
  { w: 1180, h: 820, touch: true },
  { w: 1440, h: 900, touch: false },
] as const;

function rgb(css: string): [number, number, number] {
  const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(css);
  if (!m) throw new Error(`not a colour: ${css}`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}
function lum([r, g, b]: [number, number, number]): number {
  const c = [r, g, b].map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
const ratio = (a: string, b: string) => {
  const [x, y] = [lum(rgb(a)), lum(rgb(b))].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};

async function fieldStyle(page: Page, selector: string) {
  return page.locator(selector).first().evaluate((el) => {
    const s = getComputedStyle(el);
    return { border: s.borderTopColor, bg: s.backgroundColor };
  });
}

for (const { w, h, touch } of SIZES) {
  test.describe(`Settings design check at ${w}`, { tag: ["@FR-01.38"] }, () => {
    test.use({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch && w < 600 });

    test(`field frames reach 3:1 and fields are white (${w})`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto("/settings/reminder-mail");
      await expect(page.locator("#reminder-mail-recipient")).toBeVisible();
      for (const sel of ["#reminder-mail-recipient", "#reminder-mail-format", "#reminder-mail-interval"]) {
        const { border, bg } = await fieldStyle(page, sel);
        expect(ratio(border, "rgb(255, 255, 255)"), `${sel} frame on white`).toBeGreaterThanOrEqual(3);
        expect(bg, `${sel} fill`).toBe("rgb(255, 255, 255)");
      }
    });

    test(`Codex and Terminal fields are white with the same frame (${w})`, async ({ page }) => {
      await page.goto("/settings/codex");
      const sel = page.getByTestId("settings-codex-availability-select");
      await expect(sel).toBeVisible();
      const a = await sel.evaluate((el) => ({ bg: getComputedStyle(el).backgroundColor, b: getComputedStyle(el).borderTopColor }));
      expect(a.bg).toBe("rgb(255, 255, 255)");
      expect(ratio(a.b, "rgb(255, 255, 255)")).toBeGreaterThanOrEqual(3);
    });

    test(`the sub-line names the Command Center (${w})`, async ({ page }) => {
      await page.goto("/settings/terminal");
      if (w >= 820) await expect(page.getByTestId("settings-header")).toContainText("Preferences for this Command Center");
      else await expect(page.getByTestId("settings-header")).toBeVisible();
    });

    if (w >= 820) {
      test(`navigation row is dark, card at most 720px and centred together (${w})`, async ({ page }) => {
        await page.goto("/settings/terminal");
        const row = page.getByTestId("settings-nav-terminal");
        await expect(row).toBeVisible();
        const s = await row.evaluate((el) => {
          const c = getComputedStyle(el);
          const svg = getComputedStyle(el.querySelector("svg")!);
          return { bg: c.backgroundColor, color: c.color, weight: c.fontWeight, shadow: c.boxShadow, icon: svg.color };
        });
        expect(s.bg).toBe("rgb(28, 25, 23)");
        expect(s.color).toBe("rgb(255, 255, 255)");
        expect(s.icon).toBe("rgb(255, 255, 255)");
        expect(Number(s.weight)).toBeGreaterThanOrEqual(600);
        expect(s.shadow).toBe("none");
        const nav = await page.getByTestId("settings-side-nav").boundingBox();
        const card = await page.getByTestId("settings-terminal").boundingBox();
        expect(nav!.width).toBeCloseTo(240, 0);
        expect(card!.width).toBeLessThanOrEqual(720.5);
        // title row has its own hairline; the first setting row sits below it
        const head = await page.locator('[data-testid="settings-terminal"] > h2').evaluate((el) => getComputedStyle(el).borderBottomWidth);
        expect(head).toBe("1px");
        // nav + card are centred in the scroll body (equal free space left and right, within a few px)
        // The body reserves a scrollbar gutter (scrollbar-gutter: stable, so nothing jumps when a scrollbar appears), which is
        // not free space: measure against its client width, the area the content can use.
        const bodyLoc = page.getByTestId("settings-scroll-body");
        const body = await bodyLoc.boundingBox();
        const bodyClientWidth = await bodyLoc.evaluate((el) => el.clientWidth);
        const left = nav!.x - body!.x;
        const right = body!.x + bodyClientWidth - (card!.x + card!.width);
        if (card!.width >= 719) expect(Math.abs(left - right)).toBeLessThanOrEqual(8);
      });

      test(`switch and short select sit at the right end of their row (${w})`, async ({ page }) => {
        await page.goto("/settings/reminder-mail");
        const sw = page.locator("#reminder-mail-enabled");
        await expect(sw).toBeVisible();
        const card = await page.getByTestId("settings-reminder-mail").boundingBox();
        const swBox = await sw.boundingBox();
        expect(card!.x + card!.width - (swBox!.x + swBox!.width)).toBeLessThanOrEqual(32);
        // a short drop-down sits at the right end of its row, beside the label (also on a tablet)
        const time = page.locator("#reminder-mail-summary-time");
        const timeBox = await time.boundingBox();
        expect(card!.x + card!.width - (timeBox!.x + timeBox!.width)).toBeLessThanOrEqual(32);
        const label = await page.locator("label[for=reminder-mail-summary-time]").boundingBox();
        expect(timeBox!.y).toBeLessThan(label!.y + label!.height);
        // a text field takes the full card width
        const input = await page.locator("#reminder-mail-recipient").boundingBox();
        expect(input!.width).toBeGreaterThan(card!.width - 64);
      });

      test(`a select shows its whole value (${w})`, async ({ page }) => {
        await page.goto("/settings/reminder-mail");
        const fmt = page.locator("#reminder-mail-format");
        await expect(fmt).toBeVisible();
        const wrap = fmt.locator("xpath=..");
        const clipped = await wrap.evaluate((el) => {
          const v = el.querySelector(".sw-select-value") as HTMLElement | null;
          return v ? v.scrollWidth > v.clientWidth + 1 : false;
        });
        expect(clipped).toBe(false);
        await expect(wrap).toContainText("Both: one mail per item and a daily summary");
      });

      test(`Task states: the name fills the row, buttons stay at the right (${w})`, async ({ page }) => {
        await page.route("**/api/task-states", async (route) => {
          if (route.request().method() !== "GET") return route.fallback();
          await route.fulfill({ json: { data: [
            { id: "b1", label: "Backlog", color: "slate", builtin: true },
            { id: "p1", label: "Paused", color: "amber", builtin: false },
          ] } });
        });
        await page.goto("/settings/task-states");
        const row = page.locator('[data-testid^="task-state-row-"]').first();
        {
          const r = await row.boundingBox();
          const input = await row.locator("input").boundingBox();
          const del = await row.locator('[data-testid^="task-state-delete-"]').boundingBox();
          expect(input!.width).toBeGreaterThan(r!.width * 0.4);
          expect(r!.x + r!.width - (del!.x + del!.width)).toBeLessThanOrEqual(28);
        }
      });
    }

    test(`Project settings: the name field frame reaches 3:1 and the chip reads in normal case (${w})`, async ({ page, request }) => {
      const project = await seedProject(request, { name: "Frame demo" });
      try {
        await page.goto("/projects");
        await page.getByRole("button", { name: "Project settings", exact: true }).first().click();
        const { border, bg } = await fieldStyle(page, '[data-testid="project-settings-name"]');
        expect(ratio(border, "rgb(255, 255, 255)")).toBeGreaterThanOrEqual(3);
        expect(bg).toBe("rgb(255, 255, 255)");
        const chip = page.getByTestId("project-settings-actions").locator(".actions-state").first();
        expect(await chip.evaluate((el) => getComputedStyle(el).textTransform)).toBe("none");
      } finally {
        await cleanupProject(request, project);
      }
    });

    test(`a disabled field is filled differently from an enabled one (${w})`, async ({ page }) => {
      await page.goto("/settings/terminal");
      const select = page.getByTestId("settings-terminal-appearance-select");
      await expect(select).toBeVisible();
      const enabled = await select.evaluate((el) => getComputedStyle(el).backgroundColor);
      await select.evaluate((el) => { (el as HTMLSelectElement).disabled = true; });
      const disabled = await select.evaluate((el) => getComputedStyle(el).backgroundColor);
      expect(enabled).toBe("rgb(255, 255, 255)");
      expect(disabled).not.toBe(enabled);
    });

    test(`status chips read in normal case (${w})`, async ({ page, request }) => {
      const project = await seedProject(request, { name: "Chips demo" });
      try {
        await page.goto("/settings/actions");
        const chip = page.locator('[data-testid^="actions-config-state-"]').first();
        await expect(chip).toBeVisible();
        const t = await chip.evaluate((el) => getComputedStyle(el).textTransform);
        expect(t).toBe("none");
        expect(await chip.innerText()).toMatch(/^(Bundled|Custom|Malformed)$/);
      } finally {
        await cleanupProject(request, project);
      }
    });
  });
}

for (const w of [667, 744]) {
  test.describe(`Settings on a medium window (${w})`, { tag: ["@FR-01.38"] }, () => {
    test.use({ viewport: { width: w, height: 900 } });
    for (const [path, id] of [["terminal", "settings-terminal-appearance-select"], ["reminder-mail", "reminder-mail-summary-time"]] as const) {
      test(`${path}: the label is not squeezed and the control stays inside the card (${w})`, async ({ page }) => {
        await page.goto(`/settings/${path}`);
        const ctl = id.startsWith("settings-") ? page.getByTestId(id) : page.locator(`#${id}`);
        await expect(ctl).toBeVisible();
        const card = (await ctl.locator("xpath=ancestor::*[contains(@class,'settings-card')][1]").boundingBox())!;
        const c = (await ctl.boundingBox())!;
        expect(c.x).toBeGreaterThanOrEqual(card.x);
        expect(c.x + c.width).toBeLessThanOrEqual(card.x + card.width + 1);
        const label = (await ctl.locator("xpath=ancestor::*[contains(@class,'settings-row--inline')][1]//*[contains(@class,'settings-label')][1]").boundingBox())!;
        // beside the label it leaves the label at least 120px; otherwise it sits below the label
        expect(label.width >= 120 || c.y >= label.y + label.height - 1).toBe(true);
      });
    }
  });
}
