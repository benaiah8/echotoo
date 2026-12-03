/**
 * Group tap resolver (Feed / Detail / compact).
 *
 * 1. Owns ACTIVE Group Up for source → manage (even if discoverable count = 0)
 * 2. Else → source overlay entry (create / see groups) — including count = 0
 */

export type GroupTapAction = "manage" | "overlay";

export function resolveGroupTapAction(input: {
  ownsActiveGroup: boolean;
  discoverableCount: number;
}): GroupTapAction {
  if (input.ownsActiveGroup) return "manage";
  // discoverableCount reserved for callers / future entry seeding; tap always opens overlay.
  void input.discoverableCount;
  return "overlay";
}
