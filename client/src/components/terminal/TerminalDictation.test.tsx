import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { TerminalDictation } from "./TerminalDictation";

vi.mock("../common/DictationControl", () => ({
  DictationControl: ({onText}: {onText:(text:string)=>void}) => <button onClick={()=>onText("Synthetic text")}>Mock record</button>,
}));
it("keeps the editable preview when cleared and only copies on explicit request",async()=>{
  const writeText=vi.fn(async()=>undefined);
  Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText}});
  render(<TerminalDictation active/>);
  fireEvent.click(screen.getByText("Mock record"));
  expect(writeText).not.toHaveBeenCalled();
  const editor=screen.getByLabelText("Dictated message");
  fireEvent.change(editor,{target:{value:""}});
  expect(editor).toBeVisible();
  expect(screen.getByRole("button",{name:"Copy"})).toBeDisabled();
  fireEvent.change(editor,{target:{value:"New draft"}});
  fireEvent.click(screen.getByRole("button",{name:"Copy"}));
  expect(writeText).toHaveBeenCalledWith("New draft");
  expect(await screen.findByRole("status")).toHaveTextContent("Copied");
  Reflect.deleteProperty(navigator,"clipboard");
  fireEvent.click(screen.getByRole("button",{name:"Copy"}));
  expect(screen.getByRole("status")).toHaveTextContent("copy it manually");
});
