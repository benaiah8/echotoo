/**
 * Edit Profile — private-account accordion expansion follows is_private.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(
  process.cwd(),
  "src/components/profile/FullScreenProfileCreation.tsx",
);

function read(): string {
  return readFileSync(SRC, "utf8").replace(/\r\n/g, "\n");
}

describe("Edit Profile privacy accordion expansion", () => {
  it("hydrates expansion from saved is_private", () => {
    const src = read();
    expect(src).toMatch(/const priv = data\.is_private \?\? false;/);
    expect(src).toMatch(/setIsPrivate\(priv\);\s*setPrivacyAccordionOpen\(priv\);/);
  });

  it("toggle Private Account syncs accordion open/closed", () => {
    const src = read();
    expect(src).toMatch(
      /const newIsPrivate = !isPrivate;\s*setIsPrivate\(newIsPrivate\);\s*setPrivacyAccordionOpen\(newIsPrivate\);/,
    );
  });

  it("opening the editor clears expansion until hydrate (account-switch safe)", () => {
    const src = read();
    expect(src).toMatch(
      /if \(open\) \{\s*usernameTouchedByUserRef\.current = false;\s*setPrivacyAccordionOpen\(false\);/,
    );
  });

  it("does not change privacy persistence / updateProfilePrivacy call sites", () => {
    const src = read();
    expect(src).toContain("updateProfilePrivacy");
    expect(src).toContain("isPrivate,");
    expect(src).toContain("socialMediaPublic");
  });
});
