import type { InterestPreferences } from "./interestPreferences";

type Snapshot = {
  viewerId: string;
  prefs: InterestPreferences;
  loadFailed: boolean;
};

let snapshot: Snapshot | null = null;

export function rememberInterestPreferencesSnapshot(
  viewerId: string,
  prefs: InterestPreferences
): void {
  snapshot = { viewerId, prefs: { ...prefs }, loadFailed: false };
}

export function readInterestPreferencesSnapshot(
  viewerId: string
): InterestPreferences | null {
  if (!snapshot || snapshot.viewerId !== viewerId) return null;
  return { ...snapshot.prefs };
}

export function markInterestPreferencesLoadFailed(viewerId: string): void {
  if (snapshot?.viewerId === viewerId) {
    snapshot = { ...snapshot, loadFailed: true };
  }
}

export function interestPreferencesLoadFailed(viewerId: string): boolean {
  return snapshot?.viewerId === viewerId && snapshot.loadFailed;
}

export function clearInterestPreferencesSnapshot(viewerId?: string | null): void {
  if (!viewerId || snapshot?.viewerId === viewerId || !snapshot) {
    snapshot = null;
  }
}

export function resetInterestPreferencesSnapshotForTests(): void {
  snapshot = null;
}
