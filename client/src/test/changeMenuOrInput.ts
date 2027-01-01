import { fireEvent, screen } from "@testing-library/react";

/** Drive the real menu option when a workflow changes a shared menu field. */
export function changeMenuOrInput(field: HTMLElement, event: { target: { value: string } }) {
  if (field.tagName !== "BUTTON" || !field.hasAttribute("data-value")) return fireEvent.change(field, event);
  if (field.getAttribute("aria-expanded") !== "true") fireEvent.click(field);
  const item = screen.getAllByRole("menuitemradio").find(option => option.getAttribute("data-value") === event.target.value);
  if (!item) throw new Error("Menu choice unavailable: " + event.target.value);
  return fireEvent.click(item);
}
