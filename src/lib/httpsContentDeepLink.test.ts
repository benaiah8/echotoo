import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  claimHttpsContentDeepLinkNavigation,
  navigateHttpsContentDeepLink,
  parseHttpsContentDeepLink,
  resetHttpsContentDeepLinkDedupForTests,
} from "./httpsContentDeepLink";
import type { Location } from "react-router-dom";

const root = join(__dirname, "../..");
const UUID = "11111111-1111-4111-8111-111111111111";

function loc(pathname: string, state: unknown = null): Location {
  return { pathname, search: "", hash: "", key: "k", state };
}

describe("parseHttpsContentDeepLink", () => {
  afterEach(() => {
    resetHttpsContentDeepLinkDedupForTests();
  });

  it("accepts valid hangout and experience HTTPS www links", () => {
    expect(
      parseHttpsContentDeepLink(
        `https://www.echotoo.com/hangout/${UUID}`
      )
    ).toEqual({
      type: "hangout",
      id: UUID,
      path: `/hangout/${UUID}`,
    });
    expect(
      parseHttpsContentDeepLink(
        `https://www.echotoo.com/experience/${UUID}/`
      )
    ).toEqual({
      type: "experience",
      id: UUID,
      path: `/experience/${UUID}`,
    });
  });

  it("rejects invalid UUID, foreign host, apex, http, and unsupported paths", () => {
    expect(
      parseHttpsContentDeepLink(
        "https://www.echotoo.com/hangout/not-a-uuid"
      )
    ).toBeNull();
    expect(
      parseHttpsContentDeepLink(
        `https://evil.example/hangout/${UUID}`
      )
    ).toBeNull();
    expect(
      parseHttpsContentDeepLink(`https://echotoo.com/hangout/${UUID}`)
    ).toBeNull();
    expect(
      parseHttpsContentDeepLink(`http://www.echotoo.com/hangout/${UUID}`)
    ).toBeNull();
    expect(
      parseHttpsContentDeepLink(`https://www.echotoo.com/u/someone`)
    ).toBeNull();
    expect(
      parseHttpsContentDeepLink(`https://www.echotoo.com/links`)
    ).toBeNull();
    expect(
      parseHttpsContentDeepLink(
        `https://www.echotoo.com/hangout/${UUID}/extra`
      )
    ).toBeNull();
  });

  it("rejects OAuth custom schemes and unsafe URL patterns", () => {
    expect(
      parseHttpsContentDeepLink(
        "com.echotoo.app://auth/callback?code=abc"
      )
    ).toBeNull();
    expect(
      parseHttpsContentDeepLink(
        "com.googleusercontent.apps.123:/oauth2redirect"
      )
    ).toBeNull();
    expect(
      parseHttpsContentDeepLink(
        `https://user:pass@www.echotoo.com/hangout/${UUID}`
      )
    ).toBeNull();
    expect(parseHttpsContentDeepLink("javascript:alert(1)")).toBeNull();
    expect(parseHttpsContentDeepLink("")).toBeNull();
  });

  it("dedupes repeated navigation claims for the same path", () => {
    const path = `/hangout/${UUID}`;
    const t0 = 1_700_000_000_000;
    expect(claimHttpsContentDeepLinkNavigation(path, t0)).toBe(true);
    expect(claimHttpsContentDeepLinkNavigation(path, t0 + 100)).toBe(false);
    expect(claimHttpsContentDeepLinkNavigation(path, t0 + 3000)).toBe(true);
    expect(
      claimHttpsContentDeepLinkNavigation(`/experience/${UUID}`, t0 + 3100)
    ).toBe(true);
  });

  it("navigates with backgroundLocation and skips same-path", () => {
    const navigate = vi.fn();
    const link = parseHttpsContentDeepLink(
      `https://www.echotoo.com/hangout/${UUID}`
    )!;
    navigateHttpsContentDeepLink(navigate, loc("/people"), link);
    expect(navigate).toHaveBeenCalledWith(`/hangout/${UUID}`, {
      state: { backgroundLocation: loc("/people") },
    });

    navigate.mockClear();
    navigateHttpsContentDeepLink(navigate, loc(`/hangout/${UUID}`), link);
    expect(navigate).not.toHaveBeenCalled();
  });

  it("detail→detail without prior background uses app Home underlay (web `/app`)", () => {
    const navigate = vi.fn();
    const nextId = "22222222-2222-4222-8222-222222222222";
    const link = parseHttpsContentDeepLink(
      `https://www.echotoo.com/experience/${nextId}`
    )!;
    // jsdom / non-Capacitor → appHomePath() === "/app"
    navigateHttpsContentDeepLink(navigate, loc(`/hangout/${UUID}`), link);
    expect(navigate).toHaveBeenCalledWith(`/experience/${nextId}`, {
      state: {
        backgroundLocation: {
          pathname: "/app",
          search: "",
          hash: "",
          key: "default",
          state: null,
        },
      },
    });
  });

  it("detail→detail preserves prior backgroundLocation when present", () => {
    const navigate = vi.fn();
    const nextId = "22222222-2222-4222-8222-222222222222";
    const link = parseHttpsContentDeepLink(
      `https://www.echotoo.com/experience/${nextId}`
    )!;
    const prior = loc("/people");
    navigateHttpsContentDeepLink(
      navigate,
      loc(`/hangout/${UUID}`, { backgroundLocation: prior }),
      link
    );
    expect(navigate).toHaveBeenCalledWith(`/experience/${nextId}`, {
      state: { backgroundLocation: prior },
    });
  });
});

describe("https content deep link wiring", () => {
  it("mounts after splash without changing OAuth or push bridges", () => {
    const app = readFileSync(join(root, "src/App.tsx"), "utf8");
    expect(app).toContain(
      'import HttpsContentDeepLinkListener from "./components/HttpsContentDeepLinkListener"'
    );
    expect(app).toContain(
      "{!showSplash && isNativeApp() && <HttpsContentDeepLinkListener />}"
    );
    expect(app).toContain("{isNativeApp() && <CapacitorOAuthListener />}");
    expect(app).toContain(
      "{!showSplash && isNativeApp() && <NativePushTapNavigationBridge />}"
    );

    const oauth = readFileSync(
      join(root, "src/components/CapacitorOAuthListener.tsx"),
      "utf8"
    );
    expect(oauth).toContain('com.echotoo.app://auth/callback');
    expect(oauth).toContain('App.addListener("appUrlOpen"');
    expect(oauth).not.toContain("parseHttpsContentDeepLink");
    expect(oauth).not.toContain("www.echotoo.com");

    const push = readFileSync(
      join(root, "src/components/NativePushTapNavigationBridge.tsx"),
      "utf8"
    );
    expect(push).toContain("navigateFromNotificationRoute");
    expect(push).not.toContain("parseHttpsContentDeepLink");

    const listener = readFileSync(
      join(root, "src/components/HttpsContentDeepLinkListener.tsx"),
      "utf8"
    );
    expect(listener).toContain("getLaunchUrl");
    expect(listener).toContain('addListener("appUrlOpen"');
    expect(listener).toContain("parseHttpsContentDeepLink");
  });
});
