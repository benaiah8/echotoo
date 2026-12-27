/**
 * Phase 4E.4–5 — Post menu + persistence + Home commit wiring contracts.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  INTEREST_PREFERENCES_COMMITTED_EVENT,
  emitInterestPreferencesCommitted,
  onInterestPreferencesCommitted,
} from "./interestPreferencesEvents";
import { normalizePostInterestTags } from "./postInterestPreferences";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

describe("PostMenu interest action (4E.4)", () => {
  const menu = () => read("src/components/ui/PostMenu.tsx");

  it("adds Update my interests via optional callback without removing Report/Edit/Delete", () => {
    const src = menu();
    expect(src).toContain("showInterestPreferences");
    expect(src).toContain("onRequestInterestPreferences");
    expect(src).toContain("Update my interests");
    expect(src).toContain('data-post-menu-interest-preferences="true"');
    expect(src).toContain("Report");
    expect(src).toContain("Edit");
    expect(src).toContain("Delete");
    expect(src).toContain("onRequestReport");
  });
});

describe("Post / PostDetailBody tag resolve + mount (4E.4)", () => {
  it("Post resolves post?.tags ?? tagsProp and mounts host", () => {
    const src = read("src/components/Post.tsx");
    expect(src).toContain("normalizePostInterestTags(post?.tags ?? tagsProp)");
    expect(src).toContain("isHomeInterestPrefsBackendEnabled()");
    expect(src).toContain("showInterestPreferences={showInterestPreferences}");
    expect(src).toContain("onRequestInterestPreferences={handleRequestInterestPreferences}");
    expect(src).toContain("PostInterestPreferencesHost");
    expect(src).toContain("resolvedPostInterestTags");
    expect(src).not.toContain("useBoundedTagCatalogBrowser");
  });

  it("PostDetailBody uses post.tags and hides in finalize shell", () => {
    const src = read("src/components/detail/PostDetailBody.tsx");
    expect(src).toContain("normalizePostInterestTags(post.tags)");
    expect(src).toContain("!composeFinalizeShell");
    expect(src).toContain("PostInterestPreferencesHost");
    expect(src).toContain("showInterestPreferences={showInterestPreferences}");
  });

  it("does not mutate post tag arrays during normalize", () => {
    const raw = ["#Coffee", "Tea", "ባህል"];
    const copy = [...raw];
    normalizePostInterestTags(raw);
    expect(raw).toEqual(copy);
  });
});

describe("PostInterestPreferencesHost persistence (4E.5)", () => {
  const host = () =>
    read("src/components/post/PostInterestPreferencesHost.tsx");

  it("loads via getMyInterestPreferences; error is not empty defaults", () => {
    const src = host();
    expect(src).toContain("getMyInterestPreferences");
    expect(src).toContain('data-post-interest-preferences-host="loading"');
    expect(src).toContain('data-post-interest-preferences-host="error"');
    expect(src).toContain("data-post-interest-preferences-retry");
    expect(src).toContain("setPhase(\"error\")");
    expect(src).not.toContain("DEFAULT_INTEREST_PREFERENCES");
    expect(src).not.toContain("inactiveHomeInterestPreferences");
  });

  it("saves full arrays via saveMyInterestPreferences; preserves include-untagged", () => {
    const src = host();
    expect(src).toContain("saveMyInterestPreferences");
    expect(src).toContain("home_interested_tags: draft.home_interested_tags");
    expect(src).toContain("home_excluded_tags: draft.home_excluded_tags");
    expect(src).toContain("home_include_untagged: draft.home_include_untagged");
    expect(src).toContain("savingRef");
    expect(src).toContain("toast.success");
    expect(src).toContain("emitInterestPreferencesCommitted(saved)");
    expect(src).toContain("PostInterestPreferencesOverlay");
    expect(src).toContain("backdropBlur={false}");
    expect(src).not.toContain("backdropVariant=\"strong\"");
    expect(src).not.toContain("post.tags =");
  });

  it("save pending / failure / retry markers remain", () => {
    const src = host();
    expect(src).toContain("if (savingRef.current) return");
    expect(src).toContain("toast.error");
    expect(src).toContain("data-post-interest-preferences-save-error");
    expect(src).toContain("data-post-interest-preferences-retry");
    expect(src).toContain("data-post-interest-preferences-saving");
  });

  it("registers video obscuring on load/error shells", () => {
    const src = host();
    expect(src).toContain("usePublishedVideoObscuringOverlay");
    expect(src).toContain("post-interest-preferences-host");
    expect(src).toContain('phase === "loading" || phase === "error"');
  });
});

describe("Home committed prefs sync (4E.5)", () => {
  it("HomePage listens for interestPreferences:committed", () => {
    const src = read("src/pages/HomePage.tsx");
    expect(src).toContain("onInterestPreferencesCommitted");
    expect(src).toContain("handleCommittedInterestPreferencesChange(prefs)");
    expect(src).toContain("committedInterestPrefs");
  });

  it("emit/subscribe helpers are event-driven (no polling)", () => {
    const src = read("src/lib/interestPreferencesEvents.ts");
    expect(INTEREST_PREFERENCES_COMMITTED_EVENT).toBe(
      "interestPreferences:committed"
    );
    expect(typeof emitInterestPreferencesCommitted).toBe("function");
    expect(typeof onInterestPreferencesCommitted).toBe("function");
    expect(src).toContain("CustomEvent");
    expect(src).toContain("addEventListener");
    expect(src).toContain("removeEventListener");
    expect(src).not.toContain("setInterval");
    expect(src).not.toContain("setTimeout");
  });

  it("does not edit Feed ranking / ProgressiveFeed / getPublicFeed in this phase", () => {
    const host = read("src/components/post/PostInterestPreferencesHost.tsx");
    const events = read("src/lib/interestPreferencesEvents.ts");
    expect(host).not.toContain("getPublicFeed");
    expect(host).not.toContain("ProgressiveFeed");
    expect(host).not.toContain("homeFeedRankingV2");
    expect(events).not.toContain("getPublicFeed");
  });
});

describe("gate / auth visibility helpers in Post", () => {
  it("menu action requires gate + auth + tags (source)", () => {
    const post = read("src/components/Post.tsx");
    expect(post).toContain("isHomeInterestPrefsBackendEnabled()");
    expect(post).toContain("!!authState?.user");
    expect(post).toContain("resolvedPostInterestTags.length > 0");
    // Gate constant itself unchanged
    const gate = read("src/lib/homeInterestPrefsGate.ts");
    expect(gate).toContain(
      "import.meta.env.DEV === true && import.meta.env.MODE === \"development\""
    );
    expect(gate).toContain("__ECHOTOO_NATIVE_CANDIDATE__");
    expect(gate).toContain("ECHOTOO_INTEREST_PREFS_CANDIDATE=1");
  });
});
