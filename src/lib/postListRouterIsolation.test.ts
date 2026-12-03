/**
 * @vitest-environment jsdom
 *
 * List Post / PostActions must not subscribe to React Router location updates.
 * Background route is snapshotted at navigation time.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { readBrowserLocationSnapshot } from "./postDetailNavigationState";

function read(rel: string): string {
  return readFileSync(resolve(process.cwd(), rel), "utf8");
}

describe("readBrowserLocationSnapshot", () => {
  const original = {
    pathname: window.location.pathname,
    search: window.location.search,
    hash: window.location.hash,
    state: window.history.state,
  };

  afterEach(() => {
    window.history.replaceState(
      original.state,
      "",
      `${original.pathname}${original.search}${original.hash}`
    );
  });

  it("reads the live browser URL and history state at call time", () => {
    window.history.replaceState(
      { backgroundLocation: { pathname: "/", search: "", hash: "", key: "bg", state: null } },
      "",
      "/u/me?tab=created#posts"
    );
    const snap = readBrowserLocationSnapshot();
    expect(snap.pathname).toBe("/u/me");
    expect(snap.search).toBe("?tab=created");
    expect(snap.hash).toBe("#posts");
    expect(snap.state).toEqual({
      backgroundLocation: {
        pathname: "/",
        search: "",
        hash: "",
        key: "bg",
        state: null,
      },
    });
    expect(snap.key).toBe("default");
  });

  it("updates when the browser URL changes between calls (no stale capture)", () => {
    window.history.replaceState(null, "", "/");
    expect(readBrowserLocationSnapshot().pathname).toBe("/");
    window.history.replaceState({ from: "profile" }, "", "/u/me");
    const second = readBrowserLocationSnapshot();
    expect(second.pathname).toBe("/u/me");
    expect(second.state).toEqual({ from: "profile" });
  });
});

describe("list Post router isolation (source)", () => {
  it("Post and PostActions do not use useLocation; they snapshot at action time", () => {
    const post = read("src/components/Post.tsx");
    const actions = read("src/components/ui/PostActions.tsx");
    expect(post).not.toMatch(/\buseLocation\s*\(/);
    expect(actions).not.toMatch(/\buseLocation\s*\(/);
    expect(post).not.toMatch(/useLocation\s*\}?\s*from\s*["']react-router-dom["']/);
    expect(actions).not.toMatch(
      /useLocation\s*\}?\s*from\s*["']react-router-dom["']/
    );
    expect(post).toContain("readBrowserLocationSnapshot");
    expect(actions).toContain("readBrowserLocationSnapshot");
    expect(post).toContain("useNavigate");
    expect(actions).toContain("useNavigate");
    expect(post).toContain("backgroundLocation: readBrowserLocationSnapshot()");
    expect(actions).toContain(
      "backgroundLocation: readBrowserLocationSnapshot()"
    );
  });

  it("keeps explicit list handoff origin + A.1 host wiring unchanged", () => {
    const post = read("src/components/Post.tsx");
    const home = read("src/sections/home/HomePostsSection.tsx");
    const own = read("src/sections/profile/OwnProfilePostsSection.tsx");
    const hide = read(
      "src/lib/publishedMedia/releasePublishedListVideoOnHostHide.ts"
    );
    expect(post).toContain("latchPublishedListHandoffOrigin");
    expect(home).toContain('publishedListOrigin="feed"');
    expect(own).toContain('publishedListOrigin="profile"');
    expect(hide).toContain("useLayoutEffect");
    expect(hide).toContain("registerPublishedListVideoHost");
    expect(post).not.toMatch(
      /React\.memo\(Post[\s\S]{0,2500}slideshowHostVisible/
    );
  });

  it("PostDetailModal still closes via backgroundLocation replace", () => {
    const modal = read("src/components/PostDetailModal.tsx");
    expect(modal).toContain("backgroundLocation");
    expect(modal).toContain("replace: true");
  });
});
