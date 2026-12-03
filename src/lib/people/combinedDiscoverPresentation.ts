/**
 * Combined Discover RPC presentation helpers.
 * Preserve server order; group consecutive Events only; Plans break runs.
 */
import { pairUpPersonKey } from "./pairUpPersonKey";
import type { DiscoverPersonAppearance } from "./groupDiscoverOpportunities";
import type {
  CombinedDiscoverItem,
  OpenPlanCandidate,
  PairUpCandidate,
} from "./types";

export type { CombinedDiscoverItem };

export type CombinedDiscoverPresentationBlock =
  | {
      type: "events";
      appearance: DiscoverPersonAppearance<PairUpCandidate>;
    }
  | {
      type: "plan";
      row: OpenPlanCandidate;
    };

export function uniqueCombinedDiscoverItems(
  items: readonly CombinedDiscoverItem[]
): CombinedDiscoverItem[] {
  const seen = new Set<string>();
  const out: CombinedDiscoverItem[] = [];
  for (const item of items) {
    const id = item.row.opportunity_id;
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(item);
  }
  return out;
}

export function appendCombinedDiscoverItems(
  prev: readonly CombinedDiscoverItem[],
  incoming: readonly CombinedDiscoverItem[]
): CombinedDiscoverItem[] {
  return uniqueCombinedDiscoverItems([...prev, ...incoming]);
}

/**
 * Collapse consecutive Events that share a person key into one appearance.
 * A Plan always starts a new block (never enters person-key rotation).
 */
export function presentCombinedDiscoverItems(
  items: readonly CombinedDiscoverItem[]
): CombinedDiscoverPresentationBlock[] {
  const blocks: CombinedDiscoverPresentationBlock[] = [];
  let run: PairUpCandidate[] = [];
  let runPersonKey: string | null = null;
  let runIndex = 0;

  const flushEvents = () => {
    if (run.length === 0 || runPersonKey == null) return;
    const personKey = runPersonKey;
    blocks.push({
      type: "events",
      appearance: {
        personKey,
        appearanceKey: `${personKey}#c${runIndex}`,
        opportunities: run,
      },
    });
    runIndex += 1;
    run = [];
    runPersonKey = null;
  };

  for (const item of items) {
    if (item.kind === "plan") {
      flushEvents();
      blocks.push({ type: "plan", row: item.row });
      continue;
    }
    const personKey = pairUpPersonKey(item.row);
    if (runPersonKey != null && personKey !== runPersonKey) {
      flushEvents();
    }
    if (runPersonKey == null) runPersonKey = personKey;
    run.push(item.row);
  }
  flushEvents();
  return blocks;
}
