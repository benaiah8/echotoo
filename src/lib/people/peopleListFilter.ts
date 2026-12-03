/**
 * Optional People list filters. Empty means the existing unfiltered RPC.
 * Cache and request keys append this only when a filter is set, so the
 * unfiltered key stays identical.
 */

export type PeopleSourceKind = "hangout" | "experience" | "all";

export type PeopleListFilter = {
  query?: string | null;
  occursFrom?: string | null;
  occursTo?: string | null;
  sourceKind?: PeopleSourceKind | null;
};

export function normalizePeopleListFilter(
  filter?: PeopleListFilter | null
): Required<Pick<PeopleListFilter, "query" | "occursFrom" | "occursTo" | "sourceKind">> | null {
  if (!filter) return null;
  const query = filter.query?.trim() ?? "";
  const occursFrom = filter.occursFrom?.trim() ?? "";
  const occursTo = filter.occursTo?.trim() ?? "";
  const sourceKind =
    filter.sourceKind === "hangout" ||
    filter.sourceKind === "experience" ||
    filter.sourceKind === "all"
      ? filter.sourceKind
      : "";
  if (!query && !occursFrom && !occursTo && !sourceKind) return null;
  return {
    query,
    occursFrom,
    occursTo,
    sourceKind: sourceKind || null,
  };
}

/** Suffix beginning with ":". Empty when unfiltered. */
export function peopleListFilterCacheKey(
  filter?: PeopleListFilter | null
): string {
  const normalized = normalizePeopleListFilter(filter);
  if (!normalized) return "";
  return [
    `:q=${encodeURIComponent((normalized.query ?? "").toLowerCase())}`,
    `:from=${normalized.occursFrom}`,
    `:to=${normalized.occursTo}`,
    `:kind=${normalized.sourceKind ?? ""}`,
  ].join("");
}

export function peopleListRpcArgs(
  filter?: PeopleListFilter | null,
  options?: { includeSourceKind?: boolean }
): Record<string, string> {
  const normalized = normalizePeopleListFilter(filter);
  if (!normalized) return {};
  const args: Record<string, string> = {};
  if (normalized.query) args.p_query = normalized.query;
  if (normalized.occursFrom) args.p_occurs_from = normalized.occursFrom;
  if (normalized.occursTo) args.p_occurs_to = normalized.occursTo;
  if (
    options?.includeSourceKind &&
    normalized.sourceKind &&
    normalized.sourceKind !== "all"
  ) {
    args.p_source_kind = normalized.sourceKind;
  }
  return args;
}
