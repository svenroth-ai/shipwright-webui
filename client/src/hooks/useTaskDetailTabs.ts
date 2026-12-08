/*
 * useTaskDetailTabs — which view of Task Detail is on screen.
 *
 * Wide screens: Mission | Files & Terminal (remembered per browser).
 * Phone: Mission | Terminal | Files | Info, derived from the same state plus
 * the compact pane, so every existing "show the terminal" path keeps working.
 *
 * A deep link (`?pane=mission`, from the Ship's Log) shows the Mission view
 * WITHOUT saving it, so every other way into a task keeps its own default.
 */
import { useCallback, useEffect, useState } from "react";

import { useLocalStorage } from "./useLocalStorage";
import type { MissionTab } from "../components/external/mission/MissionTabRow";
import type { PaneId } from "../components/external/compactPane";

const MISSION_TAB_STORAGE_KEY = "webui:task-detail-mission-tab";

export type PhoneTaskTab = "mission" | "terminal" | "files" | "info";

export function useTaskDetailTabs(phone: boolean, taskId?: string) {
  // Default "files" keeps the terminal the mount-default view.
  const [stored, setStored] = useLocalStorage<MissionTab>(MISSION_TAB_STORAGE_KEY, "files");
  const [linked, setLinked] = useState<MissionTab | null>(null);
  const [infoSelected, setInfoSelected] = useState(false);
  const [activePane, setActivePane] = useState<PaneId>("center");

  // The route keeps the page mounted from one task to the next; what was only
  // chosen for the last task must not follow.
  useEffect(() => {
    setLinked(null);
    setInfoSelected(false);
    setActivePane("center");
  }, [taskId]);

  // Leaving the phone layout drops its Info choice; what Info showed lives in
  // Mission on the wider layout. Adjusted during render: nothing unmounts.
  const [wasPhone, setWasPhone] = useState(phone);
  if (wasPhone !== phone) {
    setWasPhone(phone);
    if (!phone && infoSelected) {
      setInfoSelected(false);
      setLinked("mission");
    }
  }

  const missionTab = linked ?? stored;
  const infoOpen = phone && infoSelected;

  const setMissionTab = useCallback(
    (tab: MissionTab) => {
      setLinked(null);
      setInfoSelected(false);
      setStored(tab);
    },
    [setStored],
  );
  const showTerminal = useCallback(() => {
    setMissionTab("files");
    setActivePane("center");
  }, [setMissionTab]);
  // The project has no Mission tab: show Files without touching the saved choice.
  const fallBackToFiles = useCallback(() => setLinked("files"), []);
  const showLinkedMission = useCallback(() => {
    setInfoSelected(false);
    setLinked("mission");
  }, []);

  const phoneTab: PhoneTaskTab = infoOpen
    ? "info"
    : missionTab === "mission"
      ? "mission"
      : activePane === "center"
        ? "terminal"
        : "files";

  const selectPhoneTab = useCallback(
    (tab: PhoneTaskTab) => {
      if (tab === "info") {
        setInfoSelected(true);
        return;
      }
      setMissionTab(tab === "mission" ? "mission" : "files");
      if (tab !== "mission") setActivePane(tab === "terminal" ? "center" : "left");
    },
    [setMissionTab],
  );

  return {
    missionTab,
    setMissionTab,
    infoOpen,
    openInfo: useCallback(() => setInfoSelected(true), []),
    activePane,
    setActivePane,
    phoneTab,
    selectPhoneTab,
    showTerminal,
    showLinkedMission,
    fallBackToFiles,
    /** The Files & Terminal row is the view on screen. */
    workspaceShown: missionTab === "files" && !infoOpen,
  };
}
