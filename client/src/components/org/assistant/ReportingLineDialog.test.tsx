import { changeMenuOrInput } from "../../../test/changeMenuOrInput";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { ApiError } from "../../../lib/externalApi";
import type { AssistantPageView } from "../../../lib/assistantApi";
import { saveAssistantSettings } from "../../../lib/assistantEditApi";
import { useOrgChart } from "../../../hooks/useOrgChart";
import { ReportingLineDialog } from "./ReportingLineDialog";

vi.mock("../../../hooks/useOrgChart", () => ({
  ORG_CHART_QUERY_KEY: ["org", "chart"],
  useOrgChart: vi.fn(),
}));
vi.mock("../../../lib/assistantEditApi", async (original) => ({
  ...await original<typeof import("../../../lib/assistantEditApi")>(),
  saveAssistantSettings: vi.fn(),
}));

const assistant = { id: "writer", rev: 3, reportsTo: { id: "product", name: "Product owner" } } as AssistantPageView;
const leads = {
  writer: { name: "Writer", manages: ["editor"] },
  editor: { name: "Editor", manages: ["proofreader"] },
  proofreader: { name: "Proofreader", manages: [] },
  product: { name: "Product owner", manages: ["writer"] },
  backup: { name: "Product owner", manages: [] },
};

function open() {
  const onClose = vi.fn();
  render(<QueryClientProvider client={new QueryClient()}><ReportingLineDialog view={assistant} onClose={onClose} /></QueryClientProvider>);
  return { onClose, save: screen.getByRole("button", { name: "Save" }), field: screen.getByLabelText("Reports to") };
}

it("offers You and unrelated superiors, disambiguates names and saves with the displayed revision", async () => { // @covers FR-01.71
  vi.mocked(useOrgChart).mockReturnValue({ data: { leads } } as unknown as ReturnType<typeof useOrgChart>);
  vi.mocked(saveAssistantSettings).mockResolvedValue({ id: "writer", rev: 4, changed: true });
  const { onClose, save, field } = open();
  fireEvent.click(field);
  expect(screen.getAllByRole("menuitemradio").map((option) => option.textContent)).toEqual(["You", "Product owner (product)", "Product owner (backup)"]);
  expect(save).toBeDisabled();
  changeMenuOrInput(field, { target: { value: "" } });
  fireEvent.click(save);
  await waitFor(() => expect(saveAssistantSettings).toHaveBeenCalledWith("writer", "reporting", 3, { reportsTo: null }));
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
});

it("keeps a stale move visible and asks for current settings before another save", async () => { // @covers FR-01.71
  vi.mocked(useOrgChart).mockReturnValue({ data: { leads } } as unknown as ReturnType<typeof useOrgChart>);
  vi.mocked(saveAssistantSettings).mockRejectedValueOnce(new ApiError("conflict", 412, { error: "conflict" }));
  const { onClose, save, field } = open();
  changeMenuOrInput(field, { target: { value: "backup" } });
  fireEvent.click(save);
  expect(await screen.findByRole("alert")).toHaveTextContent("This assistant changed");
  expect(field).toHaveValue("backup");
  expect(save).toBeDisabled();
  expect(onClose).not.toHaveBeenCalled();
});

it("explains when the hierarchy cannot be confirmed", () => { // @covers FR-01.71
  vi.mocked(useOrgChart).mockReturnValue({ isError: true } as ReturnType<typeof useOrgChart>);
  const { save } = open();
  expect(screen.getByRole("alert")).toHaveTextContent("The organisation chart could not be read.");
  expect(save).toBeDisabled();
});
