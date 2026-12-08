/*
 * LaneFilterMenu — hide the Pipelines or Campaigns lane from the board filter
 * (tablet; the phone has the same choice in its filter sheet). The dot on the
 * button says that something is hidden. FR-01.38.
 */
import { Layers } from "lucide-react";

import { BOARD_LANE_IDS, setLanePref, useBoardLanePrefs, type BoardLaneId } from "../../lib/boardLanePrefs";
import { FacetFilterMenu } from "./FacetFilterMenu";

export const HIDE_LANE_LABEL: Record<BoardLaneId, string> = {
  pipelines: "Hide pipelines",
  campaigns: "Hide campaigns",
};

export function LaneFilterMenu() {
  const prefs = useBoardLanePrefs();
  const hidden = new Set<string>(BOARD_LANE_IDS.filter((id) => prefs[id].hidden));
  return (
    <FacetFilterMenu
      title="Lanes"
      icon={<Layers size={15} />}
      testIdPrefix="board-lane-filter"
      allLabel="Show all"
      options={BOARD_LANE_IDS.map((id) => ({ value: id, label: HIDE_LANE_LABEL[id] }))}
      active={hidden}
      onToggle={(v) => {
        const id = v as BoardLaneId;
        setLanePref(id, { hidden: !prefs[id].hidden });
      }}
      onReset={() => BOARD_LANE_IDS.forEach((id) => setLanePref(id, { hidden: false }))}
    />
  );
}
