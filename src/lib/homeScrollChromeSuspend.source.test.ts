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
    expect(home).toContain('retainedPaneElement("home")');
    expect(home).toContain(
      'target.addEventListener("scroll", check, { passive: true })'
    );
    expect(home).toMatch(/},\s*\[\s*isHomeTabActive\s*\]\s*\)/);
  });

  it("passes enabled: isHomeTabActive into useScrollDirection", () => {
    expect(home).toContain("useScrollDirection({");
    expect(home).toContain("...HOME_SCROLL_CHROME_OPTS");
    expect(home).toContain("enabled: isHomeTabActive");
    expect(home).toContain('scrollElement: () => retainedPaneElement("home")');
  });

  it("useScrollDirection defaults enabled and skips listener when disabled", () => {
    expect(hook).toContain("enabled?: boolean");
    expect(hook).toContain("const enabled = options?.enabled !== false");
    expect(hook).toContain("if (!enabled) return;");
    expect(hook).toContain(
      'target.addEventListener("scroll", onScroll, { passive: true })'
    );
    expect(hook).toContain("enabled,");
  });

  it("reinitializes scroll references on (re)enable", () => {
    expect(hook).toContain("let lastY = readY()");
    expect(hook).toContain(
      "if (useIntent && lastY < minScrollYToHide)"
    );
    expect(hook).toContain('setScrollDir("up")');
  });

  it("preserves other consumers on their own pane without an enabled gate", () => {
    const messagesCall = messages.slice(
      messages.indexOf("useScrollDirection({"),
      messages.indexOf("useScrollDirection({") + 280,
    );
    const notificationsCall = notifications.slice(
      notifications.indexOf("useScrollDirection({"),
      notifications.indexOf("useScrollDirection({") + 160,
    );
    expect(messagesCall).toContain('[data-tab="messages"]');
    expect(notificationsCall).toContain('retainedPaneElement("notifications")');
    expect(messagesCall).not.toMatch(/enabled\s*:/);
    expect(notificationsCall).not.toMatch(/enabled\s*:/);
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
