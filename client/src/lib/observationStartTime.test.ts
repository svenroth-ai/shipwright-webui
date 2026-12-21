import { expect, it } from "vitest";
import { observationStartInstants } from "./observationStartTime";

it("refuses impossible calendar dates and minutes skipped by daylight saving", () => {
  const zone = "Europe/Zurich";
  expect(observationStartInstants("2026-02-31T09:00", zone)).toEqual([]);
  expect(observationStartInstants("2026-03-29T02:30", zone)).toEqual([]);
  expect(observationStartInstants("2026-03-29T03:30", zone)).toEqual(["2026-03-29T01:30:00.000Z"]);
});

it("offers both distinct instants when a local minute occurs twice", () => {
  expect(observationStartInstants("2026-10-25T02:30", "Europe/Zurich")).toEqual(["2026-10-25T00:30:00.000Z", "2026-10-25T01:30:00.000Z"]);
  expect(observationStartInstants("2026-04-05T01:45", "Australia/Lord_Howe")).toEqual(["2026-04-04T14:45:00.000Z", "2026-04-04T15:15:00.000Z"]);
});
