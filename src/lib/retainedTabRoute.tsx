/**
 * Stable route slices for retained tabs.
 *
 * React Router's location context notifies every `useLocation()` consumer on
 * every bottom-tab hop. These slices stay referentially equal when a retained
 * tree does not need to render: tab switches that are not post-detail, not a
 * Messages deep link, and not an own-profile publish/edit arrival.
 *
 * Click-time navigation should use `readBrowserLocationSnapshot()` instead of
 * holding `location` in a subscription.
 */
import { createContext, useContext, type ReactNode } from "react";
import {
  useLocation,
  useNavigate,
  type Location,
  type NavigateFunction,
  type NavigateOptions,
  type To,
} from "react-router-dom";
import { isPostDetailRoutePath } from "./inviteOverlayHistory";
import { isOwnProfilePublishNavigationState } from "./profilePublishNavigation";

export type RetainedRouterLocation = {
  pathname: string;
  search: string;
  hash: string;
  key: string;
  state: unknown;
};

const EMPTY_LOCATION: RetainedRouterLocation = {
  pathname: "/",
  search: "",
  hash: "",
  key: "default",
  state: null,
};

let latestLocation: RetainedRouterLocation = EMPTY_LOCATION;
let navigateCurrent: NavigateFunction = () => {};

/**
 * Latest `navigate` from the router, without subscribing the caller to location.
 * `useNavigate()` reads `useLocation()` internally, so a retained page that only
 * navigates on click still re-rendered on every bottom-tab hop.
 */
export const retainedNavigate = ((
  to: To | number,
  options?: NavigateOptions
) => {
  if (typeof to === "number") {
    navigateCurrent(to);
    return;
  }
  navigateCurrent(to, options);
}) as NavigateFunction;

export function publishRetainedRouterLocation(location: Location): void {
  latestLocation = {
    pathname: location.pathname,
    search: location.search,
    hash: location.hash,
    key: location.key,
    state: location.state,
  };
}

/** Current router location. Safe in event handlers and in renders that already subscribed to a slice. */
export function readRetainedRouterLocation(): RetainedRouterLocation {
  return latestLocation;
}

/**
 * `useLocation()` equivalent for click handlers. React Router stores the user
 * state on `history.state.usr` and the location key on `history.state.key`.
 */
export function readRouterLocationSnapshot(): Location {
  const raw =
    typeof window !== "undefined"
      ? (window.history.state as { usr?: unknown; key?: string } | null)
      : null;
  const hasUsr = raw != null && typeof raw === "object" && "usr" in raw;
  return {
    pathname:
      typeof window !== "undefined" ? window.location.pathname || "/" : "/",
    search: typeof window !== "undefined" ? window.location.search || "" : "",
    hash: typeof window !== "undefined" ? window.location.hash || "" : "",
    key: hasUsr && typeof raw?.key === "string" ? raw.key : "default",
    state: hasUsr ? (raw?.usr ?? null) : null,
  };
}

export const PostDetailRouteContext = createContext(false);

/** Home / tour / composer predicate (`isPostDetailRoutePath`). Stable `false` across bottom-tab hops. */
export function usePostDetailRouteOpen(): boolean {
  return useContext(PostDetailRouteContext);
}

export const PublishedMediaDetailRouteContext = createContext(false);

/**
 * List-video pause predicate. Matches `PublishedMediaSurface`'s
 * `isPostDetailPath` (substring, not the stricter home regex).
 */
export function isPublishedMediaDetailPath(pathname: string): boolean {
  return (
    pathname.includes("/experience/") || pathname.includes("/hangout/")
  );
}

export function usePublishedMediaDetailRouteOpen(): boolean {
  return useContext(PublishedMediaDetailRouteContext);
}

export const MessagesRouteSliceContext = createContext("idle");

export function useMessagesRouteSlice(): string {
  return useContext(MessagesRouteSliceContext);
}

export function messagesRouteSlice(
  pathname: string,
  search: string,
  key: string
): string {
  const onMessages =
    pathname === "/messages" || pathname.startsWith("/messages/");
  if (!onMessages) {
    const requests =
      new URLSearchParams(search).get("tab") === "requests" ? ":requests" : "";
    return `idle${requests}`;
  }
  return `live:${pathname}?${search}#${key}`;
}

export const ProfilePublishTokenContext = createContext("");

export function useProfilePublishToken(): string {
  return useContext(ProfilePublishTokenContext);
}

export function profilePublishToken(state: unknown, key: string): string {
  if (!isOwnProfilePublishNavigationState(state)) return "";
  return `${key}:${state.postId ?? ""}`;
}

export const ProfileEditRequestedContext = createContext(false);

export function useProfileEditRequested(): boolean {
  return useContext(ProfileEditRequestedContext);
}

export function profileEditRequested(pathname: string, search: string): boolean {
  const onProfile =
    pathname === "/u/me" || pathname === "/profile" || pathname === "/me";
  if (!onProfile) return false;
  return new URLSearchParams(search).get("edit") === "1";
}

export function RetainedRouteSignals({ children }: { children: ReactNode }) {
  const location = useLocation();
  const navigate = useNavigate();
  publishRetainedRouterLocation(location);
  navigateCurrent = navigate;
  const postDetail = isPostDetailRoutePath(location.pathname);
  const mediaDetail = isPublishedMediaDetailPath(location.pathname);
  const messagesSlice = messagesRouteSlice(
    location.pathname,
    location.search,
    location.key
  );
  const publishToken = profilePublishToken(location.state, location.key);
  const editRequested = profileEditRequested(location.pathname, location.search);

  return (
    <PostDetailRouteContext.Provider value={postDetail}>
      <PublishedMediaDetailRouteContext.Provider value={mediaDetail}>
        <MessagesRouteSliceContext.Provider value={messagesSlice}>
          <ProfilePublishTokenContext.Provider value={publishToken}>
            <ProfileEditRequestedContext.Provider value={editRequested}>
              {children}
            </ProfileEditRequestedContext.Provider>
          </ProfilePublishTokenContext.Provider>
        </MessagesRouteSliceContext.Provider>
      </PublishedMediaDetailRouteContext.Provider>
    </PostDetailRouteContext.Provider>
  );
}
