/**
 * Phase 5I — lifecycle contract. Navigation architecture stays as accepted in 5G.
 * These checks fail if a later change remounts warm content, subscribes a
 * retained screen to the whole router, or folds badges back into list renders.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

const RETAINED_SCREENS = [
  "src/pages/HomePage.tsx",
  "src/pages/OwnProfilePage.tsx",
  "src/pages/people/PeoplePage.tsx",
  "src/pages/people/PeopleDiscoverCombinedBody.tsx",
  "src/pages/people/MatchDeckOverlay.tsx",
  "src/pages/people/GroupUpDeckBody.tsx",
  "src/pages/messages/MessagesInboxPage.tsx",
  "src/components/PublishedMediaSurface.tsx",
  "src/components/profile/ProfileTopBar.tsx",
  "src/components/profile/ProfileSocialOpportunityCard.tsx",
  "src/components/profile/ProfileSearchResults.tsx",
  "src/components/people/PeopleCommentComposerOverlay.tsx",
];

describe("Phase 5I lifecycle contract", () => {
  const combined = read("src/pages/people/PeopleDiscoverCombinedBody.tsx");
  const hook = read("src/hooks/useCombinedDiscoverCandidates.ts");
  const inbox = read("src/pages/messages/MessagesInboxPage.tsx");
  const badge = read("src/lib/refreshRequestsAttentionBadge.ts");
  const app = read("src/App.tsx");
  const router = read("src/router/AppRouter.tsx");
  const container = read("src/router/PersistentTabContainer.new.tsx");
  const home = read("src/pages/HomePage.tsx");
  const profile = read("src/pages/OwnProfilePage.tsx");

  it("loads Combined on first show and keeps the column afterwards", () => {
    expect(combined).toContain("const columnMountedRef = useRef(false)");
    expect(combined).toContain("if (visible) columnMountedRef.current = true");
    expect(combined).toContain("const showRetainedColumn = columnMountedRef.current");
    expect(combined).toContain("{showRetainedColumn ? (");
    expect(combined).not.toContain("{visible ? (");
    expect(combined).toContain(
      'data-people-combined-presentation={visible ? "live" : "held"}'
    );
  });

  it("suspends People and Messages work while inactive without unmounting the shell", () => {
    expect(hook).toContain("if (!peopleActive || !followBrowsingRef.current)");
    expect(hook).toContain(
      "if (!peopleActive && (loadedIdentityRef.current !== identity || !hasLoadedRef.current))"
    );
    expect(hook).toContain('reason: "people_inactive"');
    expect(hook).toContain("peopleActiveRef.current === true");
    expect(hook).toContain("if (!peopleActiveRef.current) return");
    expect(combined).toContain("if (!visible) return null");
    expect(combined).toContain("if (!visibleRef.current) return");
    expect(inbox).toContain("messagesListsOpened");
    expect(inbox).toContain(
      "enabled: Boolean(viewerUserId) && messagesListsOpened"
    );
    expect(inbox).toContain("if (!messagesListsOpenedRef.current)");
    expect(container).toContain('display: tabVisible(tab) ? "block" : "none"');
    expect(container).toContain('paneStyle("home")');
    expect(container).toContain('paneStyle("people")');
    expect(container).toContain('paneStyle("messages")');
    expect(container).toContain(
      'display: tabVisible("notifications") ? "block" : "none"'
    );
    expect(container).not.toContain("content-visibility");
  });

  it("keeps retained screens off broad router subscriptions", () => {
    for (const rel of RETAINED_SCREENS) {
      const src = read(rel);
      expect(src, rel).not.toMatch(/\buseLocation\s*\(/);
      expect(src, rel).not.toMatch(/\buseNavigate\s*\(/);
    }
    expect(inbox).toContain("retainedNavigate");
    expect(profile).toContain("retainedNavigate");
    expect(read("src/pages/people/MatchDeckOverlay.tsx")).toContain(
      "retainedNavigate"
    );
  });

  it("keeps essential background services off the retained list render", () => {
    expect(app).toContain("<MessagesUnreadRealtimeMount />");
    expect(app).toContain("<MessagesActivitiesAttentionMount />");
    expect(app).toContain("<PostEngagementRealtimeMount />");
    expect(inbox).not.toContain("<MessagesUnreadRealtimeMount");
    expect(badge).toContain("setRequestsAttention");
    expect(badge).not.toContain("setRows");
    expect(badge).not.toContain("setGroups");
  });

  it("keeps independent scroll restore and Create cover", () => {
    expect(home).toContain('useTabShellVisible("home")');
    expect(home).toContain("wasHomeShellVisibleForScrollRef");
    expect(home).toContain("saveScrollPosition(browseFeedCacheKey, y)");
    expect(profile).toContain('useTabShellVisible("profile")');
    expect(combined).toContain("tryPeopleFeedScrollRestore");
    expect(router).toContain("tabsCovered={isCreateRoute}");
    expect(container).toContain("if (covered) return false;");
    expect(read("src/lib/dataCacheEviction.ts")).toContain(
      "DATA_CACHE_MAX_MEMORY_ENTRIES = 48"
    );
  });
});
