import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  DISCOVER_PHOTO_BROWSE_REQUIRED_ACCENT,
  DISCOVER_PHOTO_BROWSE_REQUIRED_MESSAGE,
  DISCOVER_PHOTO_BROWSE_REQUIRED_PREFIX,
} from "../../lib/pairUpPhotoPromptCopy";

function read(rel: string): string {
  return readFileSync(new URL(`../../../${rel}`, import.meta.url), "utf8");
}

describe("PeoplePhotoBrowseRequired Discover copy", () => {
  it("uses one concise message with accent on add a profile photo", () => {
    expect(DISCOVER_PHOTO_BROWSE_REQUIRED_MESSAGE).toBe(
      "To keep discovering more people, add a profile photo.",
    );
    expect(
      `${DISCOVER_PHOTO_BROWSE_REQUIRED_PREFIX}${DISCOVER_PHOTO_BROWSE_REQUIRED_ACCENT}.`,
    ).toBe(DISCOVER_PHOTO_BROWSE_REQUIRED_MESSAGE);
    expect(DISCOVER_PHOTO_BROWSE_REQUIRED_ACCENT).toBe("add a profile photo");
  });
});

describe("PeoplePhotoBrowseRequired source flow", () => {
  const ui = read("src/components/people/PeoplePhotoBrowseRequired.tsx");

  it("reuses ProfilePhotoQuickSetup for the three-card experience", () => {
    expect(ui).toContain('from "../profile/ProfilePhotoQuickSetup"');
    expect(ui).toContain("<ProfilePhotoQuickSetup");
    expect(ui).toContain("compact");
    expect(ui).toContain("acquisitionPortalClassName");
  });

  it("Add Photo opens setup; acquisition stays inside QuickSetup", () => {
    expect(ui).toContain('data-people-photo-browse-required-add="true"');
    expect(ui).toContain("openSetup");
    expect(ui).toContain("setSetupOpen(true)");
    expect(ui).not.toContain("MediaAcquisitionSheet");
    expect(ui).not.toContain("AvatarCropModal");
    expect(ui).not.toContain("openAddPhotos({ preferChooser");
  });

  it("keeps setup open after qualifying save; Continue to Discover exits", () => {
    expect(ui).toContain("shellActive = open || setupOpen");
    expect(ui).toContain("PEOPLE_PHOTO_BROWSE_CONTINUE_DISCOVER_LABEL");
    expect(ui).toContain("data-people-photo-browse-continue-discover");
    expect(ui).toContain("data-people-photo-browse-go-discover");
    expect(ui).toContain("Keep setup open after the first qualifying save");
    expect(ui).toContain("bg-transparent");
    expect(ui).toContain("deriveQuickSetupHeading");
    expect(ui).toContain("showAboveCards");
    expect(ui).toContain('data-people-photo-browse-heading="add-another"');
    expect(ui).toContain("DISCOVER_PHOTO_BROWSE_REQUIRED_MESSAGE");
    expect(ui).toContain("DISCOVER_PHOTO_BROWSE_REQUIRED_ACCENT");
    expect(ui).toContain('data-people-photo-browse-message="true"');
    expect(ui).not.toContain("REQUIRED_PHOTO_PROMPT_DESCRIPTION");
    expect(ui).not.toContain('data-people-photo-browse-description="true"');
    expect(ui).not.toMatch(
      /hasQualifyingUploadedProfilePhoto\(next\)[\s\S]{0,80}setSetupOpen\(false\)/,
    );
  });

  it("Close / back returns to required chrome while ineligible", () => {
    expect(ui).toContain("exitSetup");
    expect(ui).toContain("consumeBack");
    expect(ui).toContain("subscribeAndroidHardwareBack");
    expect(ui).toContain('data-people-photo-browse-setup-close="true"');
    expect(ui).toContain('showRequiredChrome = open && !setupOpen');
  });

  it("qualifying save syncs browse gate without auto-dismissing setup", () => {
    expect(ui).toContain("hasManagedOwnUploadedProfilePhoto");
    expect(ui).toContain("syncPeoplePhotoBrowseGateWithEligibility");
  });
});
