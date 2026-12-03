/**
 * M5.4A — Group chat reuses the existing DM image composer/send pipeline.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  dmImageSendErrorMessage,
  planIndependentDmComposeSend,
} from "./clientPolicy";

const root = process.cwd();

function read(path: string): string {
  return readFileSync(join(root, path), "utf8");
}

describe("M5.4A group image UI enablement", () => {
  const page = read("src/pages/messages/DirectMessagePage.tsx");
  const api = read("src/api/services/dmImage.ts");
  const bubble = read("src/components/messages/DmImageBubble.tsx");
  const edit = read("src/lib/messages/messageEdit.ts");

  const beginStart = page.indexOf("const beginPhotoFile");
  const beginEnd = page.indexOf("const handlePickPhoto");
  const beginBody = page.slice(beginStart, beginEnd);
  const pickStart = page.indexOf("const handlePickPhoto");
  const pickEnd = page.indexOf("useEffect(() => {\n    const id = photoUi?.clientMessageId");
  const pickBody = page.slice(pickStart, pickEnd > pickStart ? pickEnd : undefined);
  const photoButtonStart = page.indexOf('aria-label="Add a photo"');
  const photoButtonEnd = page.indexOf("</button>", photoButtonStart);
  const photoButton = page.slice(
    photoButtonStart,
    photoButtonEnd > photoButtonStart ? photoButtonEnd : undefined
  );

  it("enables the shared photo picker for active group composers", () => {
    expect(page).toContain("DmComposerImagePlus");
    expect(page).toContain('aria-label="Add a photo"');
    expect(page).toContain("pickImagesFromLibrary({ maxCount: 1 })");
    // No longer DM-only wrappers around the plus control / preview.
    expect(page).not.toContain("{!isGroup ? (");
    expect(page).not.toContain("{!isGroup && photoUi");
    expect(page).toContain("{photoUi && !editTarget ? (");
  });

  it("disables photo pick when membership is inactive or editing", () => {
    expect(beginBody).toContain("membershipInactive");
    expect(beginBody).toContain("editTargetRef.current");
    expect(beginBody).not.toMatch(/^\s*isGroup\s*\|\|/m);
    expect(pickBody).toContain("membershipInactive");
    expect(pickBody).toContain("editTargetRef.current");
    expect(pickBody).not.toMatch(/^\s*isGroup\s*\|\|/m);
    expect(photoButton).toContain("membershipInactive");
    expect(photoButton).toContain("!!editTarget");
    expect(photoButton).toContain('editTarget ? "hidden"');
  });

  it("clears staged photo when membership becomes inactive", () => {
    expect(page).toContain(
      "inactive/dissolved membership clears staged photo"
    );
    expect(page).toMatch(
      /if \(!membershipInactive\) return;[\s\S]*releasePhotoAttempt\(\);/
    );
  });

  it("reuses the existing image send service (no text fallback)", () => {
    expect(page).toContain("sendDirectImageMessage");
    expect(api).toContain("export async function sendDirectImageMessage");
    expect(api).toContain("dm-image-upload-url");
    expect(api).toContain("dm-image-commit");
    const runStart = page.indexOf("const runPhotoSend");
    const runEnd = page.indexOf("const beginPhotoFile");
    const runBody = page.slice(runStart, runEnd);
    expect(runBody).toContain("sendDirectImageMessage");
    expect(runBody).not.toContain("sendMessage(");
    expect(runBody).toContain('phase: "failed"');
    expect(runBody).not.toContain('phase: "sent"');
  });

  it("keeps one-image-per-send and cancel preview", () => {
    expect(page).toContain("pickImagesFromLibrary({ maxCount: 1 })");
    expect(page).toContain("removeSelectedPhoto");
    expect(page).toContain('aria-label="Remove photo"');
    expect(page).toContain("planIndependentDmComposeSend");
  });

  it("plans group photo sends like unlocked DM conversations", () => {
    expect(
      planIndependentDmComposeSend({
        hasText: true,
        hasPhoto: true,
        isGroup: true,
        unlocked: false,
        canSend: false,
        messagesRemaining: 0,
        qualifyingSentCount: 0,
      }).mode
    ).toBe("both");
    expect(
      planIndependentDmComposeSend({
        hasText: false,
        hasPhoto: true,
        isGroup: true,
        unlocked: false,
        canSend: false,
        messagesRemaining: 0,
        qualifyingSentCount: 0,
      }).mode
    ).toBe("photo_only");
  });

  it("maps group authorization errors without implying success", () => {
    expect(dmImageSendErrorMessage("Group has been deleted")).toMatch(
      /group has been deleted/i
    );
    expect(dmImageSendErrorMessage("Not a member")).toMatch(/no longer/i);
    expect(dmImageSendErrorMessage("Not a participant")).toMatch(/no longer/i);
    expect(dmImageSendErrorMessage("opaque edge failure")).toBe(
      "Could not send photo."
    );
  });

  it("renders group images through DmImageBubble and keeps Edit text-only", () => {
    expect(page).toContain("DmImageBubble");
    expect(bubble).toContain('alt="Photo"');
    expect(bubble).not.toContain("object_path");
    expect(bubble).not.toContain("getPublicUrl");
    expect(edit).toContain("messageSupportsEditActions");
    expect(edit).toContain('return kind === "text"');
    expect(page).toContain("canShowMessageEditAction");
  });

  it("preserves DM request-mode access blocks on the photo control", () => {
    expect(beginBody).toContain("accessBlocksSend");
    expect(pickBody).toContain("accessBlocksSend");
    expect(photoButton).toContain("accessBlocksSend");
  });
});
