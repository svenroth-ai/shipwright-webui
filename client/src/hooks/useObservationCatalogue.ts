import { useInfiniteQuery, useQueryClient, type QueryKey } from "@tanstack/react-query";

import type { ObservationCatalog } from "../lib/assistantWizardApi";

export function useObservationCatalogue(
  key: QueryKey, fetchPage: (page: string | undefined, signal: AbortSignal) => Promise<ObservationCatalog>,
) {
  const cache = useQueryClient();
  const catalog = useInfiniteQuery({
    queryKey: key,
    queryFn: ({ pageParam, signal }) => fetchPage(pageParam, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextPage,
    retry: false,
    staleTime: 30_000,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const pages = catalog.data?.pages;
  const first = pages?.[0];
  const changed = pages?.at(-1)?.pageChanged === true;
  const current = !pages || !first || catalog.isError || changed ? undefined : {
    ...first,
    claude: pages.flatMap((page) => page.claude),
    codex: pages.flatMap((page) => page.codex),
    incomplete: pages.some((page) => page.incomplete && !page.nextPage),
  };
  const refresh = async () => {
    if (pages && pages.length > 1) cache.setQueryData(key, {
      pages: pages.slice(0, 1),
      pageParams: catalog.data?.pageParams.slice(0, 1),
    });
    await catalog.refetch();
  };
  return { ...catalog, current, refresh, changed };
}
