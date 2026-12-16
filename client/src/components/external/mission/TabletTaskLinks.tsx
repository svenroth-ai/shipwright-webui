/*
 * TabletTaskLinks — the project and the Ship's Log link in the header of a
 * tablet-width Task Detail that uses the four-tab layout (FR-01.38). The wider
 * layouts carry them in the tab row; the phone keeps them in the Info tab.
 */
import { Link } from "react-router-dom";
import { BookOpen } from "lucide-react";

import type { ExternalTask } from "../../../lib/externalApi";
import { useStandaloneView } from "../../../lib/standaloneView";
import { ProjectChipMenu } from "../ProjectChipMenu";
import { SHIPS_LOG_ROUTE } from "./MissionTabRow";

export function TabletTaskLinks({ task }: { task: ExternalTask }) {
  const standalone = useStandaloneView();
  return (
    <>
      <ProjectChipMenu task={task} />
      {!standalone && (
        <Link to={SHIPS_LOG_ROUTE} className="task-tablet-log" data-testid="mission-open-ships-log-header">
          <BookOpen size={14} aria-hidden="true" />
          Shiplog
        </Link>
      )}
    </>
  );
}
