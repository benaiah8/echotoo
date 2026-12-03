/**
 * Home scroll chrome listeners must suspend while the Home tab is hidden.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(__dirname, "..");

function read(rel: string): string {
  return readFileSync(join(root, rel), "utf8");
}

describe("Home scroll chrome suspend (source)", () => {
  const home = read("pages/HomePage.tsx");
  const hook = read("hooks/useScrollDirection.ts");
  const messages = read("pages/messages/MessagesInboxPage.tsx");
  const notifications = read("pages/NotificationPage.tsx");

  it("gates Home isAtTop scroll listener on isHomeTabActive", () => {
    expect(home).toContain("useTabActive(\"home\")");
    expect(home).toMatch(/if\s*\(\s*!isHomeTabActive\s*\)\s*return\s*;/);
    expect(home).toContain(
      'window.addEventListener("scroll", check, { passive: true })'
    );
    expect(home).toMatch(/},\s*\[\s*isHomeTabActive\s*\]\s*\)/);
  });

  it("passes enabled: isHomeTabActive into useScrollDirection", () => {
    expect(home).toContain("useScrollDirection({");
    expect(home).toContain("...HOME_SCROLL_CHROME_OPTS");
    expect(home).toContain("enabled: isHomeTabActive");
  });

  it("useScrollDirection defaults enabled and skips listener when disabled", () => {
    expect(hook).toContain("enabled?: boolean");
    expect(hook).toContain("const enabled = options?.enabled !== false");
    expect(hook).toContain("if (!enabled) return;");
    expect(hook).toContain(
      'window.addEventListener("scroll", onScroll, { passive: true })'
    );
    expect(hook).toContain("enabled,");
  });

  it("reinitializes scroll references on (re)enable", () => {
    expect(hook).toContain("let lastY = window.scrollY");
    expect(hook).toContain(
      "if (useIntent && lastY < minScrollYToHide)"
    );
    expect(hook).toContain('setScrollDir("up")');
  });

  it("preserves other consumers without enabled call-site changes", () => {
    expect(messages).toMatch(/useScrollDirection\(\s*\)/);
    expect(notifications).toMatch(/useScrollDirection\(\s*\)/);
    expect(messages).not.toMatch(
      /useScrollDirection\(\s*\{[^}]*enabled\s*:/
    );
    expect(notifications).not.toMatch(
      /useScrollDirection\(\s*\{[^}]*enabled\s*:/
    );
  });

  it("keeps Home chrome peek and search contracts visibility-gated", () => {
    expect(home).toContain(
      'dispatchBottomTabPeek("home", effectiveHomeTopHidden)'
    );
    expect(home).toContain("if (!isHomeTabActive) return;");
    expect(home).toContain("effectiveHomeAtTop");
    expect(home).toContain("homePostSearchActive ? true : isAtTop");
  });
});
