/*
 * The "The last run stopped: ..." line beside a recorded stop: left out where it
 * repeats the stop, shown where it says more. Invented values only.
 */
import { describe, expect, it } from "vitest";

import type { SwChangeDetail } from "./sw-change-reader.js";
import { buildSwMissionContext } from "./sw-mission.js";

const cause = "Stopped by the operator";
const added = "Stopped by the operator in the WebUI";
const lines = (report: string, steps: object[] = []) => {
  const change = {
    id: "invented-change", intent: "Invented", next_step: "stop", reason: cause, steps, reviews: [],
    question: { question: cause, answer_kind: "resume", unavailable: null },
  } as unknown as SwChangeDetail;
  const context = buildSwMissionContext("invented-change", { change, error: null }, { available: false }, `The last run stopped: ${report}`);
  return context.record.feed!.cards.map((c) => c.text);
};

// @covers FR-01.01
describe("the run's line beside a recorded stop", () => {
  it("is left out when it says no more", () => {
    for (const shown of [lines(cause), lines(`${cause}; `), lines(`${cause}; ${added}`, [{ step: "stop", reason: added }])]) {
      expect(shown).toContain(`Stopped: ${cause}`);
      expect(shown.join("|")).not.toContain("The last run stopped");
    }
  });

  it("is shown when the stop records could not be committed", () => {
    const failed = `${cause}; Stop records could not be committed: invented; settle pending Git work and commit the stop records before resuming`;
    expect(lines(failed, [{ step: "stop", reason: cause }])).toContain(`The last run stopped: ${failed}`);
  });
});
