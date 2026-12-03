/**
 * Feed SourceGroupsOverlay visual refinement contracts.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

describe("SourceGroupsOverlay visual refinement", () => {
  const overlay = read("src/components/social/SourceGroupsOverlay.tsx");
  const rail = read("src/components/social/SourceGroupsRail.tsx");
  const peopleNav = read("src/pages/people/PeopleFeedTopNav.tsx");

  it("sizes panel to drawer sheet pad so the floating capsule is not clipped", () => {
    expect(overlay).toContain("SHEET_BOTTOM_PAD");
    expect(overlay).toContain(
      "height: `calc(100dvh - (${SHEET_BOTTOM_PAD}))`"
    );
    expect(overlay).toContain(
      'data-source-groups-clip-fix="sheet-pad-aware-height"'
    );
    expect(overlay).not.toContain(
      "marginBottom: `calc(-1 * ${SHEET_BOTTOM_PAD})`"
    );
    expect(overlay).toContain("data-source-groups-footer");
  });

  it("uses drawer backdrop as the only frost — content has no opaque black wash", () => {
    expect(overlay).toContain("backdropVariant=\"strong\"");
    expect(overlay).toContain("data-source-groups-overlay=\"v7-unified-frost\"");
    expect(overlay).toContain('data-source-groups-frost-surface="drawer-backdrop"');
    expect(overlay).toContain("bg-transparent");
    expect(overlay).not.toContain("overlayFrostClass");
    expect(overlay).not.toMatch(/#060608_9\d%/);
    expect(overlay).not.toMatch(/#07070a_9\d%/);
    expect(overlay).not.toContain("backdrop-blur-[24px]");
    expect(rail).not.toContain("backdrop-blur");
  });

  it("uses subtle-edged capsule: X circle → flat Create → Discover compass", () => {
    const footerAt = overlay.indexOf("data-source-groups-footer");
    const capsuleAt = overlay.indexOf("data-source-groups-nav-capsule");
    const closeAt = overlay.indexOf("data-source-groups-close");
    const createAt = overlay.indexOf("data-source-groups-create-flat");
    const discoverAt = overlay.indexOf("data-source-groups-discover");
    expect(footerAt).toBeGreaterThan(0);
    expect(capsuleAt).toBeGreaterThan(footerAt);
    expect(closeAt).toBeGreaterThan(capsuleAt);
    expect(createAt).toBeGreaterThan(closeAt);
    expect(discoverAt).toBeGreaterThan(createAt);

    expect(overlay).toContain('data-source-groups-capsule-edge="subtle"');
    expect(overlay).toContain("border-black/[0.12]");
    expect(overlay).toContain("app-dark:border-white/12");
    expect(overlay).not.toContain("border-[var(--bottom-tab-border)]");
    expect(overlay).not.toContain("bottom-tab-pill-ring");
    expect(overlay).not.toContain("bg-[var(--glass-bg)]");
    expect(overlay).toContain(
      "bg-[color-mix(in_oklab,var(--surface)_94%,var(--text)_6%)]"
    );
    expect(overlay).toContain("PiCompassBold");
    expect(peopleNav).toContain("discover: PiCompassBold");
    expect(overlay).toContain('aria-label="Discover groups"');
    expect(overlay).toContain('title="Discover groups"');
    expect(overlay).not.toContain("translate-x-[-2.5px] translate-y-[2.5px]");
    expect(overlay).not.toContain("border-t border-");
  });

  it("scopes darker card surfaces to Feed overlay cards only", () => {
    const card = read("src/components/social/SourceGroupCard.tsx");
    expect(card).toContain('data-source-group-card-surface="overlay"');
    expect(card).toContain(
      "app-dark:[&_[data-people-group-up-card]]:bg-[color-mix(in_oklab,var(--surface-2)_72%,#050506)]"
    );
    expect(card).toContain("app-dark:[&_[data-people-group-up-card]]:border-white/30");
    const people = read("src/components/people/PeopleGroupUpFeedCard.tsx");
    expect(people).not.toContain("data-source-group-card-surface");
  });
});
