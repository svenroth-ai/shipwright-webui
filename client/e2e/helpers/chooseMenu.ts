import type { Locator } from "@playwright/test";

export async function chooseMenu(field: Locator, choice: string | {label: string}) {
  const page = field.page();
  if (await field.getAttribute("aria-expanded") !== "true") await field.click();
  const options = page.getByRole("menuitemradio");
  const target = typeof choice === "string"
    ? options.and(page.locator("[data-value=" + JSON.stringify(choice) + "]"))
    : page.getByRole("menuitemradio", {name: choice.label, exact: true});
  await target.click();
}
