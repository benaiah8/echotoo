/**
 * Light-mode yellow/gold foreground contrast.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  BRAND_DARK_LIGHT,
  BRAND_READABLE_LIGHT,
  BRAND_YELLOW,
  DARK_BG,
  LIGHT_BG,
  LIGHT_CANVAS,
  LIGHT_SURFACE,
  LIGHT_SURFACE_2,
  PHOTO_GATE_BACKING_WHITE_MIX,
  REPRESENTATIVE_PHOTO_BACKDROPS,
  contrastHex,
  contrastRatio,
  mixHex,
  parseHex,
  peoplePhotoGateBackedHeading,
  peoplePhotoGateFrost,
} from "./brandForegroundContrast";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

function themeLightBlock(css: string): string {
  const start = css.indexOf(".theme-light {");
  const end = css.indexOf("\n}", start);
  return css.slice(start, end);
}

describe("brand foreground tokens", () => {
  const css = read("src/index.css");
  const light = themeLightBlock(css);

  it("keeps dark-mode bright yellow and sets a darker light-mode gold foreground", () => {
    expect(css).toContain("--brand: #f7d047");
    expect(css).toContain("--brand-readable: var(--brand)");
    expect(light).toContain(`--brand-readable: ${BRAND_READABLE_LIGHT}`);
    expect(light).toContain(`--brand-dark: ${BRAND_DARK_LIGHT}`);
    expect(light).toContain("--brand: #f7d047");
  });

  it("meets WCAG AA for light gold on confirmed opaque surfaces", () => {
    const gold = BRAND_READABLE_LIGHT;
    const toast = mixHex(LIGHT_SURFACE, LIGHT_SURFACE_2, 0.78);
    const chip = mixHex(LIGHT_BG, BRAND_YELLOW, 0.12);
    const pairs: Array<[string, ReturnType<typeof parseHex> | string]> = [
      ["white", LIGHT_BG],
      ["canvas", LIGHT_CANVAS],
      ["surface", LIGHT_SURFACE],
      ["surface-2", LIGHT_SURFACE_2],
    ];
    for (const [name, bg] of pairs) {
      const ratio =
        typeof bg === "string"
          ? contrastHex(gold, bg)
          : contrastRatio(parseHex(gold), bg);
      expect(ratio, name).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrastRatio(parseHex(gold), toast)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(parseHex(gold), chip)).toBeGreaterThanOrEqual(4.5);
    expect(contrastHex(BRAND_YELLOW, LIGHT_BG)).toBeLessThan(4.5);
    expect(contrastHex(BRAND_DARK_LIGHT, LIGHT_SURFACE_2)).toBeLessThan(4.5);
  });

  it("keeps accepted dark-mode yellow contrast on dark surfaces", () => {
    expect(contrastHex(BRAND_YELLOW, DARK_BG)).toBeGreaterThanOrEqual(4.5);
    expect(contrastHex(BRAND_READABLE_LIGHT, DARK_BG)).toBeLessThan(4.5);
  });
});

describe("frosted profile-photo overlay contrast", () => {
  it("does not treat the 18% frost hex as a guaranteed background", () => {
    const pale = peoplePhotoGateFrost(REPRESENTATIVE_PHOTO_BACKDROPS.pale);
    const dark = peoplePhotoGateFrost(REPRESENTATIVE_PHOTO_BACKDROPS.darkPhoto);
    expect(contrastRatio(parseHex(BRAND_YELLOW), pale)).toBeLessThan(4.5);
    expect(contrastRatio(parseHex(BRAND_READABLE_LIGHT), dark)).toBeLessThan(4.5);
  });

  it("meets AA on representative photos after the local light heading wash", () => {
    expect(PHOTO_GATE_BACKING_WHITE_MIX).toBe(0.96);
    for (const [name, photo] of Object.entries(REPRESENTATIVE_PHOTO_BACKDROPS)) {
      const backed = peoplePhotoGateBackedHeading(photo);
      expect(
        contrastRatio(parseHex(BRAND_READABLE_LIGHT), backed),
        name,
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        contrastRatio(parseHex("#0b0b0c"), backed),
        `${name} body`,
      ).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("wires both photo-gate titles to the shared readable token and keeps frost", () => {
    const people = read("src/components/people/PeoplePhotoBrowseRequired.tsx");
    const prompt = read("src/components/profile/ProfilePhotoPromptOverlay.tsx");
    expect(people).toContain("text-[var(--brand-readable)]");
    expect(people).toContain("DISCOVER_PHOTO_BROWSE_REQUIRED_ACCENT");
    expect(people).toContain(
      "app-light:bg-[color-mix(in_oklab,var(--bg)_96%,transparent)]",
    );
    expect(people).toContain('data-ios-frost=""');
    expect(people).toContain('backdropFilter: "blur(10px)"');
    expect(people).toContain(
      'backgroundColor: "color-mix(in oklab, var(--bg) 18%, transparent)"',
    );
    expect(people).toContain("app-light:text-[var(--brand)]");
    expect(prompt).toContain("text-[var(--brand-readable)]");
    expect(prompt).toContain(
      "app-light:bg-[color-mix(in_oklab,var(--bg)_96%,transparent)]",
    );
    expect(prompt).toContain('backdropFilter: "blur(11px)"');
    expect(prompt).toContain("app-light:text-[var(--brand)]");
  });
});

describe("other yellow foreground text and preserved decorative yellow", () => {
  it("uses the readable token for confirmed light-surface text consumers", () => {
    const files = [
      "src/pages/people/PeopleDiscoverCombinedBody.tsx",
      "src/pages/people/PeopleDiscoverTodayBody.tsx",
      "src/components/social/SocialActionToast.tsx",
      "src/components/ui/WelcomeModal.tsx",
      "src/pages/policy/PolicyPage.tsx",
      "src/pages/CreateCategoryPage.tsx",
      "src/components/create/CreateFlowNoticeStack.tsx",
      "src/components/create/CreateFinalizeKeyInfoBlock.tsx",
      "src/pages/reviews/ReportsReviewPage.tsx",
      "src/components/profile/FullScreenProfileCreation.tsx",
      "src/components/WebOnlyPublicBanner.tsx",
      "src/components/WebOnlyHomeHero.tsx",
    ];
    for (const file of files) {
      expect(read(file), file).toContain("brand-readable");
    }
    expect(read("src/index.css")).toContain("color: var(--brand-readable)");
    expect(read("src/components/social/SocialActionToast.tsx")).toContain(
      'className="text-[var(--brand-readable)]"',
    );
  });

  it("leaves decorative yellow, icons, and yellow-on-ink buttons unchanged", () => {
    expect(read("src/components/home/HomeFiltersOverlay.tsx")).toContain(
      'PiMapPinFill className="h-4 w-4 shrink-0 text-[var(--brand)]"',
    );
    expect(read("src/components/profile/ProfileCompletionChecklist.tsx")).toContain(
      "bg-[var(--brand)]/20 text-[var(--brand)]",
    );
    expect(read("src/components/profile/ProfilePhotoQuickSetup.tsx")).toContain(
      "text-[18px] font-bold leading-none text-[var(--brand)]",
    );
    expect(read("src/components/people/PeoplePhotoBrowseRequired.tsx")).toContain(
      "app-light:bg-[var(--brand-ink)] app-light:text-[var(--brand)]",
    );
    expect(read("src/pages/people/MatchDeckOverlay.tsx")).toContain(
      "data-duo-match-toast-heart",
    );
    expect(read("src/pages/people/MatchDeckOverlay.tsx")).toContain(
      'text-[var(--brand)]"',
    );
    expect(read("src/lib/socialActionUi.ts")).toContain(
      "bg-[#F7D047] text-[#29232B]",
    );
    expect(read("src/index.css")).toContain(".ui-btn--primary");
    expect(read("src/index.css")).toMatch(
      /\.ui-btn--primary \{[\s\S]*?background: var\(--brand\);[\s\S]*?color: var\(--brand-ink\);/,
    );
    expect(read("src/App.css")).toContain("color: var(--brand);");
    expect(read("src/pages/LinksPage.tsx")).toContain("text-[#F7D047]");
    expect(read("src/components/desktop/DesktopMarketingPanel.tsx")).toContain(
      "text-[var(--brand)]",
    );
  });
});
