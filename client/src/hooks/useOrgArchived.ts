/*
 * useOrgArchived — the archived assistants for the Org page's
 * "n archived assistants" link (assistant-sessions WU 14A, AS-18). Read from
 * Leadwright's state file by the server (no CLI call); enabled only while
 * Leadwright is present, like every other Leadwright surface.
 */

import { useQuery } from "@tanstack/react-query";

import { fetchArchivedAssistants } from "../lib/orgApi";

export const ORG_ARCHIVED_QUERY_KEY = ["org", "archived"] as const;

export function useOrgArchived(enabled: boolean) {
  return useQuery({
    queryKey: ORG_ARCHIVED_QUERY_KEY,
    queryFn: fetchArchivedAssistants,
    enabled,
    retry: false,
    retryOnMount: false,
    staleTime: 60_000,
  });
}
