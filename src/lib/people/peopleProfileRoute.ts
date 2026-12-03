/**
 * Standard /u/:username navigation from Duo, Discover, and Groups.
 * Router state is serializable and only carries Back context.
 * People stays mounted, so deck position is not reset.
 */

export const PEOPLE_PROFILE_NAV_KIND = "people-profile" as const;

export const CLOSE_PEOPLE_PROFILE_OVERLAY_EVENT =
  "echotoo:close-people-profile-overlay";

export type PeopleProfileNavScope = "my_plans" | "discover" | "groups";

export type PeopleProfileNavState = {
  kind: typeof PEOPLE_PROFILE_NAV_KIND;
  returnTo: string;
  scope: PeopleProfileNavScope;
  opportunityId: string;
  personKey: string;
  openKey: string;
};

type PeopleProfileLocationState = {
  peopleProfile?: PeopleProfileNavState;
};

export function peopleProfileLocationState(
  nav: Omit<PeopleProfileNavState, "kind">
): PeopleProfileLocationState {
  return {
    peopleProfile: {
      kind: PEOPLE_PROFILE_NAV_KIND,
      returnTo: nav.returnTo,
      scope: nav.scope,
      opportunityId: nav.opportunityId,
      personKey: nav.personKey,
      openKey: nav.openKey,
    },
  };
}

export function readPeopleProfileNavState(
  state: unknown
): PeopleProfileNavState | null {
  if (!state || typeof state !== "object") return null;
  const raw = (state as PeopleProfileLocationState).peopleProfile;
  if (!raw || raw.kind !== PEOPLE_PROFILE_NAV_KIND) return null;
  if (raw.scope !== "my_plans" && raw.scope !== "discover" && raw.scope !== "groups") {
    return null;
  }
  if (!raw.returnTo?.trim() || !raw.opportunityId?.trim()) return null;
  if (!raw.personKey?.trim() || !raw.openKey?.trim()) return null;
  return raw;
}

function profilePathKey(pathname: string): string | null {
  const path = pathname.split("?")[0] ?? "";
  if (path === "/profile" || path === "/u/me" || path === "/me") return "";
  if (!path.startsWith("/u/")) return null;
  const raw = path.slice(3).split("/")[0] ?? "";
  if (!raw || raw === "me") return "";
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/** True only while the location is still the profile this context opened. */
export function peopleProfileNavIsActive(
  nav: PeopleProfileNavState | null,
  pathname: string
): boolean {
  if (!nav) return false;
  const key = profilePathKey(pathname);
  if (key == null || key === "") return false;
  return key.toLowerCase() === nav.openKey.trim().toLowerCase();
}

export function profileRowMatchesOpenKey(
  row: { id?: string | null; user_id?: string | null; username?: string | null },
  openKey: string
): boolean {
  const key = openKey.trim().toLowerCase();
  if (!key) return false;
  if (row.username?.trim().toLowerCase() === key) return true;
  if (row.id?.trim().toLowerCase() === key) return true;
  if (row.user_id?.trim().toLowerCase() === key) return true;
  return false;
}
