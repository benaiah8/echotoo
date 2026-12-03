import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import LinksPage from "../pages/LinksPage";
import { PUBLIC_LINKS, PUBLIC_LINKS_PAGE } from "./publicLinks";

const root = join(__dirname, "../..");

function read(rel: string): string {
  return readFileSync(join(root, rel), "utf8");
}

describe("public links page", () => {
  it("uses the five canonical HTTPS destinations and no extra networks", () => {
    expect(PUBLIC_LINKS.playStore).toBe(
      "https://play.google.com/store/apps/details?id=com.echotoo.app"
    );
    expect(PUBLIC_LINKS.appStore).toBe(
      "https://apps.apple.com/app/id6764676789"
    );
    expect(PUBLIC_LINKS.website).toBe("https://www.echotoo.com/");
    expect(PUBLIC_LINKS.instagram).toBe(
      "https://www.instagram.com/echotoo_app/"
    );
    expect(PUBLIC_LINKS.tiktok).toBe("https://www.tiktok.com/@echotoo_app");
    expect(Object.values(PUBLIC_LINKS)).toHaveLength(5);
    expect(JSON.stringify(PUBLIC_LINKS)).not.toContain("t.me");
    expect(JSON.stringify(PUBLIC_LINKS)).not.toContain("echotoo://");

    const html = renderToStaticMarkup(createElement(LinksPage));
    for (const href of Object.values(PUBLIC_LINKS)) {
      expect(html).toContain(`href="${href}"`);
    }
    expect(html).toContain("Find plans. Find people.");
    expect(html).not.toContain("Less scrolling. More real-life moments.");
    expect(html).toContain("Google Play");
    expect(html).toContain("App Store");
    expect(html).toContain("Official website");
    expect(html).toContain("Instagram");
    expect(html).toContain("TikTok");
    expect(html).toContain('aria-label="Google Play, Android"');
    expect(html).toContain('aria-label="App Store, iPhone"');
    expect(html).toContain("GET THE APP");
    expect(html).toContain("FOLLOW US");
    expect(html).toContain("EXPLORE MORE");
    expect(html).toContain("Visit echotoo.com");
    expect(html).toContain('href="/support-echotoo"');
    expect(html).toContain('aria-label="Support EchoToo"');
    expect(html).toContain("min-h-[8.5rem]");
    expect(html.match(/grid-cols-2/g)?.length).toBe(2);
    expect(html).toContain("backdrop-blur-md");
    expect(html).not.toContain("bg-[#F7D047] text-");
    expect(html).toContain("Open in browser");
    expect(html).toContain("motion-reduce:transition-none");
    expect(html).toContain("overflow-x-hidden");
    expect(html).toContain("safe-area-inset-top");
    expect(html).toContain("/owlicon.svg");
    expect(html).not.toContain("telegram");
    expect(PUBLIC_LINKS_PAGE.title).toBe("EchoToo | Find Your People");
    expect(PUBLIC_LINKS_PAGE.image).toBe(
      "https://www.echotoo.com/icons/icon-512.png"
    );
  });

  it("is a public route and does not mount app tab chrome", () => {
    const router = read("src/router/AppRouter.tsx");
    const linksRoute = router.slice(router.indexOf("Paths.links"));
    expect(linksRoute.startsWith("Paths.links")).toBe(true);
    expect(linksRoute.slice(0, 180)).not.toContain("RequireAuthRoute");
    expect(read("src/router/Paths.ts")).toContain('links: "/links"');
    expect(read("src/components/AppFloatingChrome.tsx")).toContain(
      "pathname === Paths.links"
    );
    expect(read("src/components/DesktopShellWrapper.tsx")).toContain(
      "pathname === Paths.links"
    );
  });
});