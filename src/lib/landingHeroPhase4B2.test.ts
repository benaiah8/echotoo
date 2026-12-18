/**
 * Phase 4C.1 — clean editorial hero + Home Feed story prototype.
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { buildMarketingBodyHtml } from "./buildMarketingHtml";
import {
  LANDING_H1,
  LANDING_OPEN_WEB_APP_LABEL,
  getLandingHomepageSection,
} from "./landingMarketingContent";

const root = process.cwd();

function read(rel: string): string {
  return readFileSync(join(root, rel), "utf8");
}

describe("Phase 4C.1 editorial hero + Home Feed story", () => {
  it("shared hero copy remains approved", () => {
    expect(LANDING_H1).toBe(
      "Find things to do. Find people to do them with."
    );
    const top = getLandingHomepageSection("top");
    expect(top?.support).toContain("Discover events, places, and activities");
    expect(top?.listItems).toEqual([]);
    expect(LANDING_OPEN_WEB_APP_LABEL).toBe("Explore EchoToo");
  });

  it("discover section carries life-outside Home Feed identity", () => {
    const discover = getLandingHomepageSection("discover");
    expect(discover?.heading).toBe("Life outside");
    expect(discover?.support).toContain("sharing life outside");
    expect(discover?.blocks.map((b) => b.id)).toEqual(["events", "posts"]);
  });

  it("prerender keeps one H1 and textual explanation", () => {
    const body = buildMarketingBodyHtml();
    expect((body.match(/<h1\b/gi) ?? []).length).toBe(1);
    expect(body).toContain(LANDING_H1);
    expect(body).toContain("Explore EchoToo");
    expect(body).toContain('id="discover"');
    expect(body).toContain("Life outside");
    expect(body).toContain("sharing life outside");
  });

  it("uses clean editorial hero — no paper collage or duplicate nav", () => {
    const view = read("src/pages/landing/MarketingLandingView.tsx");
    const css = read("src/pages/landing/landingMarketing.css");
    expect(view).toContain("landing-hero");
    expect(view).toContain("landing-poster");
    expect(view).toContain("DiscoverStorySection");
    expect(view).toContain("/marketing/hero-home-feed.png");
    expect(view).toContain("landing-site-header-nav");
    expect(view).not.toContain("landing-paper-nav");
    expect(view).not.toContain("HeroPaperPhones");
    expect(view).not.toContain("paper-sheet-cream");
    expect(view).not.toContain("landing-paper-sheet");
    expect(view).not.toContain("HeroPosterCollage");
    expect(view).not.toContain("Real EchoToo screens");
    expect(css).toContain("--landing-cream");
    expect(css).toContain("--landing-offset-yellow");
    expect(css).toContain(".landing-poster");
    expect(css).toContain(".landing-device");
    expect(css).not.toContain(".landing-paper-main");
    expect(
      existsSync(join(root, "public/marketing/hero-home-feed.png"))
    ).toBe(true);
  });
});
