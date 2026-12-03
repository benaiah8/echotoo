/**
 * Task 2 — WelcomeModal published-video obscuring wiring (source).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

describe("WelcomeModal video obscuring", () => {
  const welcome = read("src/components/ui/WelcomeModal.tsx");

  it("registers usePublishedVideoObscuringOverlay(isOpen) before early return", () => {
    expect(welcome).toContain(
      'usePublishedVideoObscuringOverlay(isOpen, "welcome-modal")',
    );
    expect(
      welcome.indexOf(
        'usePublishedVideoObscuringOverlay(isOpen, "welcome-modal")',
      ),
    ).toBeLessThan(welcome.indexOf("if (!isOpen) return null"));
  });

  it("preserves X / Got it / View Website / scroll lock", () => {
    expect(welcome).toContain('onClose("x")');
    expect(welcome).toContain('onClose("got-it")');
    expect(welcome).toContain("markWebWebsiteIntent");
    expect(welcome).toContain("useOverlayBackgroundScrollLock(isOpen)");
    expect(welcome).toContain("data-echotoo-welcome-view-website");
  });
});

describe("WelcomeModal mounts + logged-out auth-on-X preserved", () => {
  it("Home / Own Profile / Other Profile mount the same WelcomeModal", () => {
    for (const page of [
      "src/pages/HomePage.tsx",
      "src/pages/OwnProfilePage.tsx",
      "src/pages/OtherProfilePage.tsx",
    ]) {
      const src = read(page);
      expect(src).toContain('from "../components/ui/WelcomeModal"');
      expect(src).toContain("<WelcomeModal");
      expect(src).toContain("isOpen={showInfoModal}");
      expect(src).toContain('source !== "x" || !pendingAuth');
      expect(src).toContain("setAuthModal(true)");
    }
  });
});

describe("Group overlay obscuring untouched by WelcomeModal fix", () => {
  it("SourceGroups still claims via obscureHold", () => {
    const groups = read("src/components/social/SourceGroupsOverlay.tsx");
    expect(groups).toContain(
      'usePublishedVideoObscuringOverlay(obscureHold, "source-groups-overlay")',
    );
    expect(groups).not.toContain(
      'usePublishedVideoObscuringOverlay(open, "source-groups-overlay")',
    );
  });
});
