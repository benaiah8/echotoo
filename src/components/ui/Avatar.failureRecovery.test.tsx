/**
 * @vitest-environment jsdom
 *
 * Arch-3: Avatar primary failure recovery + stale onLoad/onError protection.
 */
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import Avatar from "./Avatar";
import {
  clearCachedAvatar,
  getCachedAvatar,
  setCachedAvatar,
} from "../../lib/avatarCache";
import { avatarDisplayUrl } from "../../lib/avatarDisplayUrl";
import { getAvatarPresets } from "../../lib/avatarPresets";
import { resolveCachedProfilePhotosKnown } from "../../lib/profileCache";
import { hasManagedOwnUploadedProfilePhoto } from "../../lib/profilePhotoParticipationEligibility";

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
  const el = host.querySelector("[data-avatar-face-token]");
  return el?.getAttribute("data-avatar-face-token") ?? "";
}

function fireImg(host: HTMLElement, type: "load" | "error") {
  const img = host.querySelector("img");
  expect(img).toBeTruthy();
  act(() => {
    img!.dispatchEvent(new Event(type));
  });
}

describe("Avatar Arch-3 failure recovery", () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    localStorage.clear();
    clearCachedAvatar(USER_A);
    clearCachedAvatar(USER_B);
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

  it("1. valid primary image loads", () => {
    act(() => {
      root.render(
        createElement(Avatar, { url: FACE_A, userId: USER_A, size: 40 }),
      );
    });
    expect(faceToken(host)).toBe(FACE_A);
    expect(host.querySelector("img")).toBeTruthy();
    fireImg(host, "load");
    expect(getCachedAvatar(USER_A)).toBe(FACE_A);
  });

  it("2. broken primary with different valid cached alternate", () => {
    setCachedAvatar(USER_A, FACE_A2);
    act(() => {
      root.render(
        createElement(Avatar, { url: FACE_A, userId: USER_A, size: 40 }),
      );
    });
    expect(faceToken(host)).toBe(FACE_A);
    fireImg(host, "error");
    expect(faceToken(host)).toBe(FACE_A2);
    expect(host.querySelector("img")).toBeTruthy();
    expect(getCachedAvatar(USER_A)).toBe(FACE_A2);
  });

  it("3. broken primary with Echo fallback", () => {
    if (!avatarDisplayUrl(ECHO)) return;
    act(() => {
      root.render(
        createElement(Avatar, {
          url: FACE_A,
          userId: USER_A,
          echoPreset: ECHO,
          size: 40,
        }),
      );
    });
    fireImg(host, "error");
    expect(faceToken(host)).toBe(ECHO);
    expect(host.querySelector("img")?.getAttribute("src")).toBeTruthy();
  });

  it("4. broken primary without alternate or Echo → empty", () => {
    act(() => {
      root.render(
        createElement(Avatar, { url: FACE_A, userId: USER_A, size: 40 }),
      );
    });
    fireImg(host, "error");
    expect(host.querySelector("img")).toBeNull();
    expect(host.querySelector("[data-avatar-empty]")).toBeTruthy();
  });

  it("5. cached alternate equals failed primary — no retry loop", () => {
    setCachedAvatar(USER_A, FACE_A);
    act(() => {
      root.render(
        createElement(Avatar, { url: FACE_A, userId: USER_A, size: 40 }),
      );
    });
    fireImg(host, "error");
    expect(host.querySelector("img")).toBeNull();
    expect(host.querySelector("[data-avatar-empty]")).toBeTruthy();
    expect(getCachedAvatar(USER_A)).toBe(FACE_A);
  });

  it("6. cached alternate also fails — stable Echo then empty", () => {
    if (!avatarDisplayUrl(ECHO)) return;
    setCachedAvatar(USER_A, FACE_A2);
    act(() => {
      root.render(
        createElement(Avatar, {
          url: FACE_A,
          userId: USER_A,
          echoPreset: ECHO,
          size: 40,
        }),
      );
    });
    fireImg(host, "error"); // primary
    expect(faceToken(host)).toBe(FACE_A2);
    fireImg(host, "error"); // alternate
    expect(faceToken(host)).toBe(ECHO);
    fireImg(host, "error"); // echo
    expect(host.querySelector("[data-avatar-empty]")).toBeTruthy();
  });

  it("7. Google/unsupported alternate rejected by cache admission", () => {
    setCachedAvatar(USER_A, GOOGLE);
    expect(getCachedAvatar(USER_A)).toBeNull();
    act(() => {
      root.render(
        createElement(Avatar, { url: FACE_A, userId: USER_A, size: 40 }),
      );
    });
    fireImg(host, "error");
    expect(host.querySelector("[data-avatar-empty]")).toBeTruthy();
  });

  it("8–9. valid managed and legacy preserved after unrelated fail path", () => {
    setCachedAvatar(USER_A, LEGACY);
    act(() => {
      root.render(
        createElement(Avatar, { url: FACE_A, userId: USER_A, size: 40 }),
      );
    });
    fireImg(host, "error");
    expect(faceToken(host)).toBe(LEGACY);
    expect(getCachedAvatar(USER_A)).toBe(LEGACY);
  });

  it("10. new primary photo replaces previous failed image", () => {
    act(() => {
      root.render(
        createElement(Avatar, { url: FACE_A, userId: USER_A, size: 40 }),
      );
    });
    fireImg(host, "error");
    expect(host.querySelector("[data-avatar-empty]")).toBeTruthy();
    act(() => {
      root.render(
        createElement(Avatar, { url: FACE_A2, userId: USER_A, size: 40 }),
      );
    });
    expect(faceToken(host)).toBe(FACE_A2);
    expect(host.querySelector("img")).toBeTruthy();
  });

  it("11. authoritative prop change does not keep failed-primary skip forever", () => {
    act(() => {
      root.render(
        createElement(Avatar, { url: FACE_A, userId: USER_A, size: 40 }),
      );
    });
    fireImg(host, "error");
    act(() => {
      root.render(
        createElement(Avatar, {
          url: FACE_A,
          userId: USER_A,
          echoPreset: ECHO,
          size: 40,
        }),
      );
    });
    // Failed set cleared on echoPreset change — primary tried again
    expect(faceToken(host)).toBe(FACE_A);
  });

  it("12. delayed old onLoad after URL change does not poison cache", () => {
    const resolvedA = avatarDisplayUrl(FACE_A);
    expect(resolvedA).toBeTruthy();
    act(() => {
      root.render(
        createElement(Avatar, { url: FACE_A, userId: USER_A, size: 40 }),
      );
    });
    act(() => {
      root.render(
        createElement(Avatar, { url: FACE_A2, userId: USER_A, size: 40 }),
      );
    });
    expect(faceToken(host)).toBe(FACE_A2);
    // Prop effect keeps a different admissible warm face until onLoad.
    const before = getCachedAvatar(USER_A);
    expect(before).toBe(FACE_A);
    const img = host.querySelector("img")!;
    act(() => {
      // Simulate a late load from the previous request's bytes.
      img.setAttribute("src", resolvedA!);
      img.dispatchEvent(new Event("load"));
    });
    expect(getCachedAvatar(USER_A)).toBe(before);
  });

  it("13. delayed old onError after URL change does not blank new primary", () => {
    const resolvedA = avatarDisplayUrl(FACE_A);
    expect(resolvedA).toBeTruthy();
    act(() => {
      root.render(
        createElement(Avatar, { url: FACE_A, userId: USER_A, size: 40 }),
      );
    });
    act(() => {
      root.render(
        createElement(Avatar, { url: FACE_A2, userId: USER_A, size: 40 }),
      );
    });
    const img = host.querySelector("img")!;
    act(() => {
      img.setAttribute("src", resolvedA!);
      img.dispatchEvent(new Event("error"));
    });
    // Re-render to sync src; failure must not have marked FACE_A2 failed
    act(() => {
      root.render(
        createElement(Avatar, { url: FACE_A2, userId: USER_A, size: 40 }),
      );
    });
    expect(faceToken(host)).toBe(FACE_A2);
    expect(host.querySelector("img")).toBeTruthy();
  });

  it("14. delayed old callback after userId change ignored", () => {
    const resolvedA = avatarDisplayUrl(FACE_A);
    expect(resolvedA).toBeTruthy();
    act(() => {
      root.render(
        createElement(Avatar, { url: FACE_A, userId: USER_A, size: 40 }),
      );
    });
    act(() => {
      root.render(
        createElement(Avatar, { url: FACE_B, userId: USER_B, size: 40 }),
      );
    });
    const img = host.querySelector("img")!;
    act(() => {
      img.setAttribute("src", resolvedA!);
      img.dispatchEvent(new Event("load"));
      img.dispatchEvent(new Event("error"));
    });
    expect(faceToken(host)).toBe(FACE_B);
    expect(getCachedAvatar(USER_B)).toBe(FACE_B);
    expect(getCachedAvatar(USER_A)).not.toBeNull(); // may be FACE_A from earlier effect
  });

  it("15. rapid A → B → A component reuse", () => {
    act(() => {
      root.render(
        createElement(Avatar, { url: FACE_A, userId: USER_A, size: 40 }),
      );
    });
    act(() => {
      root.render(
        createElement(Avatar, { url: FACE_B, userId: USER_B, size: 40 }),
      );
    });
    act(() => {
      root.render(
        createElement(Avatar, { url: FACE_A, userId: USER_A, size: 40 }),
      );
    });
    expect(faceToken(host)).toBe(FACE_A);
    fireImg(host, "load");
    expect(getCachedAvatar(USER_A)).toBe(FACE_A);
  });

  it("16. stale onLoad cannot poison B when persist false", () => {
    act(() => {
      root.render(
        createElement(Avatar, {
          url: FACE_A,
          userId: USER_B,
          persistUrlToCache: false,
          size: 34,
        }),
      );
    });
    fireImg(host, "load");
    expect(getCachedAvatar(USER_B)).toBeNull();
  });

  it("17. BottomTab persistUrlToCache=false preserved on prop effect", () => {
    act(() => {
      root.render(
        createElement(Avatar, {
          url: FACE_A,
          userId: USER_B,
          persistUrlToCache: false,
          size: 34,
        }),
      );
    });
    expect(getCachedAvatar(USER_B)).toBeNull();
  });

  it("18. repeated same-source rerender keeps primary token", () => {
    act(() => {
      root.render(
        createElement(Avatar, { url: FACE_A, userId: USER_A, size: 40 }),
      );
    });
    const src1 = host.querySelector("img")?.getAttribute("src");
    act(() => {
      root.render(
        createElement(Avatar, { url: FACE_A, userId: USER_A, size: 40 }),
      );
    });
    expect(faceToken(host)).toBe(FACE_A);
    expect(host.querySelector("img")?.getAttribute("src")).toBe(src1);
  });

  it("19. Echo preset still resolves via avatarDisplayUrl (bundled WebP)", () => {
    if (!avatarDisplayUrl(ECHO)) return;
    act(() => {
      root.render(
        createElement(Avatar, {
          url: null,
          userId: USER_A,
          echoPreset: ECHO,
          size: 40,
        }),
      );
    });
    expect(faceToken(host)).toBe(ECHO);
    const src = host.querySelector("img")?.getAttribute("src") ?? "";
    expect(src.length).toBeGreaterThan(0);
    expect(src).not.toContain("googleusercontent");
  });

  it("20. Phase C eligibility and profile_photos_known unchanged", () => {
    expect(hasManagedOwnUploadedProfilePhoto([FACE_A], USER_A)).toBe(true);
    expect(hasManagedOwnUploadedProfilePhoto([GOOGLE], USER_A)).toBe(false);
    expect(
      resolveCachedProfilePhotosKnown({
        profile_photos: [],
        profile_photos_known: false,
      }),
    ).toBe(false);
  });
});
