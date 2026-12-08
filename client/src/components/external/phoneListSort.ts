/* The phone list's order: the desktop table's two sortable headers, both ways. */
import type { ExternalTask } from "../../lib/externalApi";

export type PhoneListSort = "updated-desc" | "updated-asc" | "title-asc" | "title-desc";

export const PHONE_LIST_SORTS: readonly { value: PhoneListSort; label: string }[] = [
  { value: "updated-desc", label: "Newest first" },
  { value: "updated-asc", label: "Oldest first" },
  { value: "title-asc", label: "Title A to Z" },
  { value: "title-desc", label: "Title Z to A" },
];

/** `newestFirst` is how groupByColumn hands the tasks over. */
export function orderPhoneList(newestFirst: ExternalTask[], sort: PhoneListSort): ExternalTask[] {
  if (sort === "updated-desc") return newestFirst;
  if (sort === "updated-asc") return [...newestFirst].reverse();
  const byTitle = [...newestFirst].sort((a, b) =>
    (a.title ?? "").localeCompare(b.title ?? "", undefined, { sensitivity: "base" }),
  );
  return sort === "title-asc" ? byTitle : byTitle.reverse();
}
