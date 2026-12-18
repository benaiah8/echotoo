/**
 * @vitest-environment jsdom
 * Arch-6 — ChooserPillAvatar identity contract alignment.
 */
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import ChooserPillAvatar from "./ChooserPillAvatar";
import {
  clearCachedAvatar,
  getCachedAvatar,
  setCachedAvatar,
} from "../../lib/avatarCache";
import { avatarDisplayUrl } from "../../lib/avatarDisplayUrl";
import { getAvatarPresets } from "../../lib/avatarPresets";
import { hasManagedOwnUploadedProfilePhoto } from "../../lib/profilePhotoParticipationEligibility";
import {
  __resetSessionOwnershipForTests,
  applyBootstrapSession,
  applySessionAuthEvent,
} from "../../lib/sessionOwnership";
import {
  LEGACY_VIEWER_AVATAR_URL_KEY,
  clearLegacyViewerPresentationKeys,
  publishVerifiedViewerFace,
  readViewerScopedFaceToken,
  splitViewerFaceToken,
} from "../../lib/viewerAvatarPresentation";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const USER_A = "11111111-1111-4111-8111-111111111111";
const USER_B = "22222222-2222-4222-8222-222222222222";
const FACE_A = `${USER_A}/avatar/aaa.webp`;
const FACE_A2 = `${USER_A}/avatar/aaa-2.webp`;
const FACE_B = `${USER_B}/avatar/bbb.webp`;
const LEGACY = "https://cdn.example.com/face.webp";
const GOOGLE =
  "https://lh3.googleusercontent.com/a/ACg8ocLTEVzPatQHyV5iqBlSWqzaN4K4fe2e2ukjzH5Os6MBQlfYZA=s96-c";
const firstPreset = getAvatarPresets()[0];
const ECHO = firstPreset ? `preset:${firstPreset.id}` : "preset:owl_01";

function faceToken(host: HTMLElement): string {
  return (
    host
      .querySelector("[data-chooser-pill-face-token]")
      ?.getAttribute("data-chooser-pill-face-token") ?? ""
  );
}

function fireImg(host: HTMLElement, type: "load" | "error") {
  const img = host.querySelector("img");
  expect(img).toBeTruthy();
  act(() => {
    img!.dispatchEvent(new Event(type));
  });
}

describe("ChooserPillAvatar Arch-6", () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    localStorage.clear();
    clearCachedAvatar(USER_A);
    clearCachedAvatar(USER_B);
    __resetSessionOwnershipForTests();
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    host.remove();
  });

  it("1. managed uploaded photo", () => {
    act(() => {
      root.render(
        createElement(ChooserPillAvatar, {
          url: FACE_A,
          userId: USER_A,
          name: "Mina",
        }),
      );
    });
    expect(faceToken(host)).toBe(FACE_A);
    expect(host.querySelector("img")).toBeTruthy();
    fireImg(host, "load");
    expect(getCachedAvatar(USER_A)).toBe(FACE_A);
  });

  it("2. supported legacy HTTPS", () => {
    act(() => {
      root.render(
        createElement(ChooserPillAvatar, {
          url: LEGACY,
          userId: USER_A,
        }),
      );
    });
    expect(faceToken(host)).toBe(LEGACY);
    fireImg(host, "load");
    expect(getCachedAvatar(USER_A)).toBe(LEGACY);
  });

  it("3. Google-only → empty (no letter invent)", () => {
    act(() => {
      root.render(
        createElement(ChooserPillAvatar, {
          url: GOOGLE,
          userId: USER_A,
          name: "Mina",
        }),
      );
    });
    expect(host.querySelector("img")).toBeNull();
    expect(
      host.querySelector("[data-chooser-pill-avatar-empty]"),
    ).toBeTruthy();
    expect(getCachedAvatar(USER_A)).toBeNull();
  });

  it("4. Google with Echo fallback", () => {
    if (!avatarDisplayUrl(ECHO)) return;
    act(() => {
      root.render(
        createElement(ChooserPillAvatar, {
          url: GOOGLE,
          echoPreset: ECHO,
          userId: USER_A,
        }),
      );
    });
    expect(faceToken(host)).toBe(ECHO);
    expect(host.querySelector("img")).toBeTruthy();
  });

  it("5. Echo-only identity", () => {
    if (!avatarDisplayUrl(ECHO)) return;
    act(() => {
      root.render(
        createElement(ChooserPillAvatar, {
          echoPreset: ECHO,
          userId: USER_A,
        }),
      );
    });
    expect(faceToken(host)).toBe(ECHO);
    expect(host.querySelector("[data-chooser-pill-avatar-empty]")).toBeNull();
  });

  it("6. empty identity", () => {
    act(() => {
      root.render(
        createElement(ChooserPillAvatar, {
          url: null,
          name: "Mina",
          userId: USER_A,
        }),
      );
    });
    expect(
      host.querySelector("[data-chooser-pill-avatar-empty]"),
    ).toBeTruthy();
  });

  it("7–8. primary failure falls back to alternate cache face", () => {
    setCachedAvatar(USER_A, FACE_A2);
    act(() => {
      root.render(
        createElement(ChooserPillAvatar, {
          url: FACE_A,
          userId: USER_A,
        }),
      );
    });
    expect(faceToken(host)).toBe(FACE_A);
    fireImg(host, "error");
    expect(faceToken(host)).toBe(FACE_A2);
    expect(host.querySelector("img")).toBeTruthy();
  });

  it("9. authoritative photo replacement", () => {
    act(() => {
      root.render(
        createElement(ChooserPillAvatar, {
          url: FACE_A,
          userId: USER_A,
        }),
      );
    });
    fireImg(host, "load");
    act(() => {
      root.render(
        createElement(ChooserPillAvatar, {
          url: FACE_A2,
          userId: USER_A,
        }),
      );
    });
    expect(faceToken(host)).toBe(FACE_A2);
  });

  it("10. authoritative last-photo removal → Echo or empty", () => {
    if (!avatarDisplayUrl(ECHO)) return;
    setCachedAvatar(USER_A, FACE_A);
    act(() => {
      root.render(
        createElement(ChooserPillAvatar, {
          url: FACE_A,
          echoPreset: ECHO,
          userId: USER_A,
        }),
      );
    });
    // Authoritative removal clears scoped cache before props omit the photo.
    clearCachedAvatar(USER_A);
    act(() => {
      root.render(
        createElement(ChooserPillAvatar, {
          url: null,
          echoPreset: ECHO,
          userId: USER_A,
        }),
      );
    });
    expect(faceToken(host)).toBe(ECHO);
    act(() => {
      root.render(
        createElement(ChooserPillAvatar, {
          url: null,
          echoPreset: null,
          userId: USER_A,
        }),
      );
    });
    expect(
      host.querySelector("[data-chooser-pill-avatar-empty]"),
    ).toBeTruthy();
  });

  it("11–12. delayed onLoad / onError respect subject identity", () => {
    const resolvedA = avatarDisplayUrl(FACE_A);
    expect(resolvedA).toBeTruthy();
    act(() => {
      root.render(
        createElement(ChooserPillAvatar, {
          url: FACE_A,
          userId: USER_A,
          persistUrlToCache: false,
        }),
      );
    });
    act(() => {
      root.render(
        createElement(ChooserPillAvatar, {
          url: FACE_B,
          userId: USER_B,
          persistUrlToCache: false,
        }),
      );
    });
    expect(faceToken(host)).toBe(FACE_B);
    const img = host.querySelector("img")!;
    act(() => {
      // Late success/failure from the prior subject's request.
      img.setAttribute("src", resolvedA!);
      img.dispatchEvent(new Event("load"));
      img.dispatchEvent(new Event("error"));
    });
    expect(getCachedAvatar(USER_A)).toBeNull();
    expect(getCachedAvatar(USER_B)).toBeNull();
    expect(faceToken(host)).toBe(FACE_B);
  });

  it("13. different userId after reuse", () => {
    act(() => {
      root.render(
        createElement(ChooserPillAvatar, {
          url: FACE_A,
          userId: USER_A,
        }),
      );
    });
    fireImg(host, "load");
    act(() => {
      root.render(
        createElement(ChooserPillAvatar, {
          url: FACE_B,
          userId: USER_B,
        }),
      );
    });
    expect(faceToken(host)).toBe(FACE_B);
    expect(getCachedAvatar(USER_A)).toBe(FACE_A);
  });

  it("14. A → B → A viewer seed never uses unscoped legacy", () => {
    applyBootstrapSession(USER_A);
    publishVerifiedViewerFace({ userId: USER_A, face: FACE_A });
    applySessionAuthEvent("SIGNED_OUT", null);
    clearLegacyViewerPresentationKeys();
    applySessionAuthEvent("SIGNED_IN", USER_B);
    localStorage.setItem(LEGACY_VIEWER_AVATAR_URL_KEY, FACE_A);
    const faceB = splitViewerFaceToken(readViewerScopedFaceToken(USER_B));
    act(() => {
      root.render(
        createElement(ChooserPillAvatar, {
          url: faceB.url,
          echoPreset: faceB.echoPreset,
          userId: USER_B,
          persistUrlToCache: false,
        }),
      );
    });
    expect(
      host.querySelector("[data-chooser-pill-avatar-empty]"),
    ).toBeTruthy();
    expect(getCachedAvatar(USER_B)).toBeNull();
  });

  it("15. cache admission: Google never lands in avatar_cache", () => {
    act(() => {
      root.render(
        createElement(ChooserPillAvatar, {
          url: GOOGLE,
          userId: USER_A,
        }),
      );
    });
    expect(getCachedAvatar(USER_A)).toBeNull();
  });

  it("16. identical source rerender keeps face token", () => {
    act(() => {
      root.render(
        createElement(ChooserPillAvatar, {
          url: FACE_A,
          userId: USER_A,
        }),
      );
    });
    act(() => {
      root.render(
        createElement(ChooserPillAvatar, {
          url: FACE_A,
          userId: USER_A,
        }),
      );
    });
    expect(faceToken(host)).toBe(FACE_A);
  });

  it("17–19. Create chooser / finalize / admin face shape", () => {
    const face = splitViewerFaceToken(FACE_A);
    act(() => {
      root.render(
        createElement(ChooserPillAvatar, {
          url: face.url,
          echoPreset: face.echoPreset,
          userId: USER_A,
          persistUrlToCache: false,
          className: "h-8 w-10",
        }),
      );
    });
    expect(faceToken(host)).toBe(FACE_A);
    fireImg(host, "load");
    expect(getCachedAvatar(USER_A)).toBeNull();

    if (!avatarDisplayUrl(ECHO)) return;
    act(() => {
      root.render(
        createElement(ChooserPillAvatar, {
          url: null,
          echoPreset: ECHO,
          userId: USER_A,
          persistUrlToCache: false,
          className: "h-8 w-12",
        }),
      );
    });
    expect(faceToken(host)).toBe(ECHO);
  });

  it("20. default pill class contract when className omitted", () => {
    act(() => {
      root.render(
        createElement(ChooserPillAvatar, {
          url: FACE_A,
          userId: USER_A,
        }),
      );
    });
    const el = host.querySelector("[data-chooser-pill-face-token]");
    expect(el?.className).toContain("h-9");
    expect(el?.className).toContain("w-14");
    expect(el?.className).toContain("rounded-full");
  });

  it("21–22. business-logic / Phase C unchanged by pill renderer", () => {
    expect(hasManagedOwnUploadedProfilePhoto([FACE_A], USER_A)).toBe(true);
    expect(hasManagedOwnUploadedProfilePhoto([], USER_A)).toBe(false);
    const chooser = readFileSync(
      join(process.cwd(), "src/components/create/CreateChooserPanel.tsx"),
      "utf8",
    );
    expect(chooser).toContain("onContinue(selected)");
    expect(chooser).toContain("persistUrlToCache={false}");
    const topBar = readFileSync(
      join(process.cwd(), "src/components/create/CreateFlowTopBar.tsx"),
      "utf8",
    );
    expect(topBar).toContain("persistUrlToCache={false}");
  });
});
