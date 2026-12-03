import { afterEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { planIndependentDmComposeSend } from "./clientPolicy";
import {
  movementExceedsScrollIntent,
  shouldIgnoreProgrammaticScroll,
  wheelExceedsScrollIntent,
} from "./dmScrollIntent";
import {
  clearDmPrivateImageCache,
  getDmPrivateSignedView,
  getDmSenderImagePreview,
  rememberDmPrivateImageBytes,
  rememberDmSenderImagePreview,
  releaseDmSenderImagePreview,
  setDmPrivateSignedView,
} from "./privateImageCache";

const root = process.cwd();

afterEach(() => {
  clearDmPrivateImageCache();
});

describe("independent photo + text send planning", () => {
  it("starts both independently in full-access conversations", () => {
    expect(
      planIndependentDmComposeSend({
        hasText: true,
        hasPhoto: true,
        isGroup: false,
        unlocked: true,
        canSend: true,
        messagesRemaining: null,
        qualifyingSentCount: 0,
      }).mode
    ).toBe("both");
  });

  it("prefers text and keeps the photo when only one request slot remains", () => {
    const plan = planIndependentDmComposeSend({
      hasText: true,
      hasPhoto: true,
      isGroup: false,
      unlocked: false,
      canSend: true,
      messagesRemaining: 1,
      qualifyingSentCount: 1,
    });
    expect(plan.mode).toBe("text_only");
    expect(plan.reason).toMatch(/photo was kept unsent/i);
  });

  it("sends neither when no request slots remain", () => {
    const plan = planIndependentDmComposeSend({
      hasText: true,
      hasPhoto: true,
      isGroup: false,
      unlocked: false,
      canSend: false,
      messagesRemaining: 0,
      qualifyingSentCount: 2,
    });
    expect(plan.mode).toBe("none");
  });

  it("allows photo-only or text-only when a single slot remains", () => {
    expect(
      planIndependentDmComposeSend({
        hasText: false,
        hasPhoto: true,
        isGroup: false,
        unlocked: false,
        canSend: true,
        messagesRemaining: 1,
        qualifyingSentCount: 1,
      }).mode
    ).toBe("photo_only");
    expect(
      planIndependentDmComposeSend({
        hasText: true,
        hasPhoto: false,
        isGroup: false,
        unlocked: false,
        canSend: true,
        messagesRemaining: 1,
        qualifyingSentCount: 1,
      }).mode
    ).toBe("text_only");
  });
});

describe("private DM image cache", () => {
  it("keys sender previews and signed views by viewer + message", () => {
    const blob = new Blob([new Uint8Array([1, 2, 3])], { type: "image/jpeg" });
    const urlA = rememberDmSenderImagePreview("viewer-a", "msg-1", blob);
    const urlB = rememberDmSenderImagePreview("viewer-b", "msg-1", blob);
    expect(urlA).toBeTruthy();
    expect(urlB).toBeTruthy();
    expect(getDmSenderImagePreview("viewer-a", "msg-1")).toBe(urlA);
    expect(getDmSenderImagePreview("viewer-b", "msg-1")).toBe(urlB);
    expect(getDmSenderImagePreview("viewer-a", "msg-2")).toBeNull();

    rememberDmPrivateImageBytes("viewer-a", "msg-1", blob, Date.now() + 60_000);
    expect(getDmPrivateSignedView("viewer-a", "msg-1", Date.now())?.objectUrl).toBeTruthy();
    expect(getDmPrivateSignedView("viewer-b", "msg-1", Date.now())).toBeNull();
  });

  it("does not treat expired transient failures as permanently fresh", () => {
    setDmPrivateSignedView("viewer-a", "msg-1", {
      url: null,
      objectUrl: null,
      expired: false,
      refreshAfter: Date.now() - 1,
      failureKind: "signing_failure",
    });
    expect(getDmPrivateSignedView("viewer-a", "msg-1", Date.now())).toBeNull();
  });

  it("clears sender previews and private bytes on logout clear", () => {
    const blob = new Blob([new Uint8Array([9])], { type: "image/webp" });
    rememberDmSenderImagePreview("viewer-a", "msg-1", blob);
    rememberDmPrivateImageBytes("viewer-a", "msg-1", blob, Date.now() + 10_000);
    clearDmPrivateImageCache();
    expect(getDmSenderImagePreview("viewer-a", "msg-1")).toBeNull();
    expect(getDmPrivateSignedView("viewer-a", "msg-1", Date.now())).toBeNull();
  });

  it("releases a sender preview without wiping another viewer's entry", () => {
    const blob = new Blob([new Uint8Array([4])], { type: "image/jpeg" });
    rememberDmSenderImagePreview("viewer-a", "msg-1", blob);
    rememberDmSenderImagePreview("viewer-b", "msg-1", blob);
    releaseDmSenderImagePreview("viewer-a", "msg-1");
    expect(getDmSenderImagePreview("viewer-a", "msg-1")).toBeNull();
    expect(getDmSenderImagePreview("viewer-b", "msg-1")).toBeTruthy();
  });
});

describe("DM image reliability source contracts", () => {
  it("sends photo and text independently with stable ids and request-slot safety", () => {
    const page = readFileSync(
      join(root, "src/pages/messages/DirectMessagePage.tsx"),
      "utf8"
    );
    expect(page).toContain("planIndependentDmComposeSend");
    expect(page).toContain("Promise.allSettled");
    expect(page).toContain("runTextSend");
    expect(page).toContain("runPhotoSend");
    expect(page).toContain("textClientMessageIdRef");
    expect(page).toContain("rememberDmSenderImagePreview");
    expect(page).toContain("previewOwnedByCache");
    const policy = readFileSync(join(root, "src/lib/dmImage/clientPolicy.ts"), "utf8");
    expect(policy).toContain(
      "Only one message left until they reply. Your photo was kept unsent."
    );
    // M2: Enter inserts newline; Send button is the only send action.
    expect(page).not.toContain(
      'if (e.key !== "Enter" || e.shiftKey) return;'
    );
    expect(page).toContain(
      "Never send from the keyboard — Send button only"
    );
    expect(page).toContain("void handleSend()");
    expect(page).toContain('data-dm-composer-primary={editTarget ? "save" : "send"}');
  });

  it("keeps sender preview until load without a second signed-URL fetch/decode", () => {
    const bubble = readFileSync(
      join(root, "src/components/messages/DmImageBubble.tsx"),
      "utf8"
    );
    const sign = readFileSync(
      join(root, "src/lib/dmImage/privateImageSign.ts"),
      "utf8"
    );
    expect(sign).toContain("signing_failure");
    expect(sign).toContain("not_readable");
    expect(sign).toContain("drainSignQueue");
    expect(sign).toContain("ensureFlush");
    expect(bubble).toContain("download_failure");
    expect(bubble).toContain("imageLoadAttempt");
    expect(bubble).toContain("signGeneration");
    expect(bubble).toContain("releaseDmSenderImagePreview");
    expect(bubble).toContain("loadSignedPrivateImage");
    expect(bubble).toContain("preferEager");
    expect(bubble).toContain('preferEager || !!senderPreview ? "eager" : "lazy"');
    expect(bubble).not.toContain("fetch(view.url)");
    expect(bubble).not.toContain("rememberDmPrivateImageBytes");
    expect(bubble).toContain("Couldn't load photo");
    expect(bubble).toContain("Photo expired");
    expect(bubble).not.toContain("getPublicUrl");
  });

  it("pins on newest tip merge and only frees after meaningful user scroll", () => {
    const page = readFileSync(
      join(root, "src/pages/messages/DirectMessagePage.tsx"),
      "utf8"
    );
    expect(page).toContain("userScrollIntentRef");
    expect(page).toContain("markProgrammaticScroll");
    expect(page).toContain("movementExceedsScrollIntent");
    expect(page).toContain("shouldIgnoreProgrammaticScroll");
    expect(page).toContain('el.addEventListener("touchmove", onTouchMove');
    expect(page).not.toContain('el.addEventListener("pointerdown", markUserIntent');
    expect(page).not.toContain('el.addEventListener("touchstart", markUserIntent');
    expect(page).toContain("newestTipId");
    expect(page).toContain("pendingScrollRestoreRef");
    expect(page).toContain('"pin_anchor"');
    expect(page).toContain("preferEager={m.id === newestTipId}");
    expect(page).toContain("[data-dm-image-bubble]");
    expect(page).toContain("photoUi?.phase ?? null");
    expect(page).toContain("yieldForDmImageUi");
  });

  it("treats only meaningful movement as scroll intent", () => {
    expect(movementExceedsScrollIntent(0, 2)).toBe(false);
    expect(movementExceedsScrollIntent(0, 8)).toBe(true);
    expect(wheelExceedsScrollIntent(2)).toBe(false);
    expect(wheelExceedsScrollIntent(12)).toBe(true);
    expect(shouldIgnoreProgrammaticScroll(100, 150)).toBe(true);
    expect(shouldIgnoreProgrammaticScroll(200, 150)).toBe(false);
  });

  it("uses a larger staged thumbnail and high-contrast remove control", () => {
    const page = readFileSync(
      join(root, "src/pages/messages/DirectMessagePage.tsx"),
      "utf8"
    );
    expect(page).toContain("h-24 w-24");
    expect(page).toContain("h-7 w-7");
    expect(page).toContain('aria-label="Remove photo"');
    expect(page).toContain("app-dark:bg-neutral-950");
    expect(page).toContain("app-dark:text-white");
  });

  it("clears the private image cache on logout", () => {
    const app = readFileSync(join(root, "src/App.tsx"), "utf8");
    expect(app).toContain('import("./lib/dmImage/privateImageCache")');
    expect(app).toContain("clearDmPrivateImageCache");
  });

  it("preserves group and shared-post messaging surfaces", () => {
    const page = readFileSync(
      join(root, "src/pages/messages/DirectMessagePage.tsx"),
      "utf8"
    );
    expect(page).toContain("SharedPostMessageCard");
    expect(page).toContain("sendMessage");
    // M5.4A: photo affordance is shared; group surfaces still present.
    expect(page).toContain("DmComposerImagePlus");
    expect(page).toContain("watchConversationMembersRealtime");
  });
});
