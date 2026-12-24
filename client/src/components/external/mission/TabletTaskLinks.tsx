/*
 * TabletTaskLinks — the Ship's Log link in the header of a tablet-width Task
 * Detail that uses the four-tab layout (FR-01.38). The wider layouts carry it
 * in the tab row; the phone keeps it in the Info tab. No project pill: a task
 * is moved to another project from its menu.
 */
import { Link } from "react-router-dom";
import { BookOpen } from "lucide-react";

import { useStandaloneView } from "../../../lib/standaloneView";
import { SHIPS_LOG_ROUTE } from "./MissionTabRow";

export function TabletTaskLinks() {
  const standalone = useStandaloneView();
  return (
    <>
      {!standalone && (
        <Link to={SHIPS_LOG_ROUTE} className="task-tablet-log" data-testid="mission-open-ships-log-header">
          <BookOpen size={14} aria-hidden="true" />
          Shiplog
        </Link>
      )}
    </>
  );
}
