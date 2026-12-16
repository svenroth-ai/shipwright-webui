/*
 * Menu keyboard checks (FR-01.38): walk an open menu with ArrowDown, and the Enter then ArrowDown step. Polls for
 * focus; never sleeps.
 */
import { expect, type Page } from "@playwright/test";

export const MENU_ITEM = '[role=menu] [role=menuitem], [role=menu] [role=menuitemradio], [role=menu] [role=menuitemcheckbox]';

/**
 * Walk INSIDE an open menu with ArrowDown (the menu is the thing under test, not the page behind it): every item
 * must take focus, show a mark (a changed outline, shadow, border or background against its resting look, since a
 * menu item is marked by its highlight), and the menu must still be open afterwards.
 */
export async function walkOpenMenu(page: Page): Promise<{ items: string[]; unmarked: string[]; leftMenu: string[]; stillOpen: boolean }> {
  // Fails when no menu is open: an empty page must never read as a passing walk.
  await expect.poll(() => page.locator(MENU_ITEM).count(), { message: "walkOpenMenu: no menu is open (an open menu has items)" }).toBeGreaterThan(0);
  const count = await page.locator(MENU_ITEM).count();
  expect(count, "an open menu has items").toBeGreaterThan(1);
  // One in-page reader: the look of every item, and which one holds focus.
  const look = () =>
    page.evaluate((sel) => {
      const all = [...document.querySelectorAll(sel)];
      const sig = (e: Element) => { const c = getComputedStyle(e); return [c.outlineStyle, c.outlineWidth, c.outlineColor, c.boxShadow, c.borderColor, c.backgroundColor].join("|"); };
      const el = document.activeElement;
      return { sigs: all.map(sig), idx: el ? all.indexOf(el) : -1, inMenu: !!el?.closest("[role=menu]"), label: (el?.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 40) };
    }, MENU_ITEM);
  // The focused item's look may still be moving (a highlight fades in): wait until two reads agree, never a fixed sleep.
  const settle = async () => {
    let last = "";
    await expect.poll(async () => { const r = await look(); const sig = r.sigs[r.idx] ?? ""; const same = sig === last; last = sig; return same; }, { intervals: [50], timeout: 2000 }).toBe(true).catch(() => {});
  };
  const out = { items: [] as string[], unmarked: [] as string[], leftMenu: [] as string[], stillOpen: false };
  const focused: Array<{ label: string; sig: string } | undefined> = [];
  let prev = -1;
  // Radix moves focus into the menu a moment after it opens: wait for it, never a fixed sleep.
  let settledAt = -2;
  await expect
    .poll(async () => { const r = await look(); const settled = r.inMenu && r.idx >= 0 && r.idx === settledAt; settledAt = r.idx; return settled; }, { message: "walkOpenMenu: focus never settled on a menu item", intervals: [80] })
    .toBe(true);
  await settle();
  const first = await look(); // opened by keyboard: Radix has already focused one item
  for (let i = 0; i < count; i++) {
    const r = i === 0 ? first : await (async () => { await page.keyboard.press("ArrowDown"); await expect.poll(async () => (await look()).idx, { timeout: 1000 }).not.toBe(prev).catch(() => {}); await settle(); return look(); })();
    if (!r.inMenu) { out.leftMenu.push(`step ${i + 1}: focus left the menu (${r.label || "page"})`); break; }
    if (i > 0 && r.idx === prev) { out.leftMenu.push(`ArrowDown did not move past "${r.label}" (seen: ${out.items.join(" > ")})`); break; }
    prev = r.idx;
    out.items.push(r.label);
    focused[r.idx] = { label: r.label, sig: r.sigs[r.idx] };
  }
  // The resting look: items that no longer hold focus, and (for the last one) the look from before it was reached.
  const end = await look();
  focused.forEach((f, idx) => {
    if (!f) return;
    const rest = idx === end.idx ? first.sigs[idx] : end.sigs[idx];
    if (idx === end.idx && idx === first.idx) return; // single focused item: no resting look to compare with
    if (rest === f.sig) out.unmarked.push(f.label);
  });
  out.stillOpen = await page.locator("[role=menu]").first().isVisible();
  return out;
}

/** Open the menu behind `triggerId` with Enter, press ArrowDown once: the menu stays open and focus moves to the next item. */
export async function expectArrowKeysStayInMenu(page: Page, triggerId: string): Promise<void> {
  const trigger = page.getByTestId(triggerId).first();
  await trigger.focus();
  await page.keyboard.press("Enter");
  const items = page.locator("[role=menu] [role=menuitem], [role=menu] [role=menuitemradio]");
  await expect(items.first()).toBeVisible();
  const at = () => items.evaluateAll((els) => (els as Element[]).indexOf(document.activeElement as Element));
  // Radix hands focus to the content and then to the first item: wait until the same item has held it for two reads.
  let last = -2;
  await expect
    .poll(async () => { const i = await at(); const settled = i >= 0 && i === last; last = i; return settled; }, { message: `${triggerId}: Enter puts focus on a menu item and it stays there`, intervals: [80] })
    .toBe(true);
  const before = await at();
  await page.keyboard.press("ArrowDown");
  await expect(page.locator("[role=menu]").first(), `${triggerId}: the menu is still open after ArrowDown`).toBeVisible();
  expect(await at(), `${triggerId}: ArrowDown moves to the next item`).toBe((before + 1) % (await items.count()));
  await page.keyboard.press("Escape");
  await expect(page.locator("[role=menu]")).toHaveCount(0);
}

/**
 * The open menu's items that are shorter than 44px. An open non-modal menu overlaps the page behind it on purpose
 * (a click outside reaches it, by the owner's decision), so what must reach 44px on touch are the menu's own items.
 */
export function smallMenuItems(page: Page): Promise<string[]> {
  return page.evaluate(
    (sel) =>
      [...document.querySelectorAll(sel)]
        .map((e) => ({ r: e.getBoundingClientRect(), t: (e.textContent ?? "").trim().slice(0, 30) }))
        .filter((x) => x.r.width > 0 && x.r.height < 44)
        .map((x) => `${Math.round(x.r.width)}x${Math.round(x.r.height)} menuitem "${x.t}"`),
    MENU_ITEM,
  );
}
