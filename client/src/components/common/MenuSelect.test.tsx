import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { MenuSelect } from "./MenuSelect";

it("keeps the external field name, stale selection, grouped and disabled choices", () => {
  const change = vi.fn();
  render(<><label htmlFor="reviewer">Reviewer</label>
    <MenuSelect id="reviewer" value="missing" onChange={change}>
      <option value="">Choose reviewer</option>
      <optgroup label="Design">
        <option value="blocked" disabled>Unavailable reviewer</option>
        <option value="designer">Design reviewer</option>
      </optgroup>
      <optgroup label="Archived" disabled><option value="archived">Archived reviewer</option></optgroup>
    </MenuSelect></>);
  const trigger = screen.getByRole("button", {name:"Reviewer"});
  expect(trigger).toHaveTextContent("Selection unavailable");
  fireEvent.click(trigger);
  const group = screen.getByRole("group", {name:"Design"});
  const unavailable = within(group).getByRole("menuitemradio", {name:"Unavailable reviewer"});
  expect(unavailable).toHaveAttribute("aria-disabled","true");
  expect(screen.getByRole("menuitemradio",{name:"Archived reviewer"})).toHaveAttribute("aria-disabled","true");
  fireEvent.click(unavailable);
  expect(change).not.toHaveBeenCalled();
  fireEvent.click(within(group).getByRole("menuitemradio", {name:"Design reviewer"}));
  expect(change).toHaveBeenCalledExactlyOnceWith("designer");
});

it("does not let rapid keyboard confirmation toggle the opening trigger", () => {
  const change = vi.fn();
  render(<MenuSelect aria-label="Project" value="" onChange={change}>
    <option value="">Choose a project</option><option value="one">One</option><option value="last">Last</option>
  </MenuSelect>);
  const trigger = screen.getByRole("button", {name:"Project"});
  fireEvent.click(trigger);
  trigger.focus();
  fireEvent.keyDown(trigger,{key:"Enter"});
  expect(change).not.toHaveBeenCalled();
  expect(trigger).toHaveAttribute("aria-expanded","true");
  fireEvent.keyDown(trigger,{key:"End"});
  expect(screen.getByRole("menuitemradio",{name:"Last"})).toHaveFocus();
});
