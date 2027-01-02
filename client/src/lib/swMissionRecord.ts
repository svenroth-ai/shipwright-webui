/*
 * swMissionRecord.ts — what the Mission context of a Shipwright 2.0 change
 * carries in place of a session transcript (mirror of server/src/core/sw-mission.ts).
 */
import type { ActivityFeed } from "./missionActivityFeedTypes";
import type { MissionContext } from "./missionContextApi";
import type { LifecycleStage } from "./narrator-transcript";

export interface SwMissionRecord {
  pending: boolean;
  summary: string;
  stage: LifecycleStage | null;
  feed: ActivityFeed;
  /** The stop whose words the feed shows. */
  swStopId?: string;
}

export type SwRecordContext = MissionContext & { record?: SwMissionRecord };

export function swRecordOf(context: MissionContext | null | undefined): SwMissionRecord | null {
  return (context as SwRecordContext | null | undefined)?.record ?? null;
}
