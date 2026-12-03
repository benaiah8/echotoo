/**
 * @vitest-environment jsdom
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import InAppNotificationBanner from "../../components/notifications/InAppNotificationBanner";
import {
  dismissInAppNotification,
  getActiveInAppNotification,
  showInAppNotification,
  type InAppNotificationPayload,
} from "./inAppNotificationBus";
import { NOTIFICATION_KINDS } from "./notificationKinds";

const PHOTO = "https://cdn.example.com/real-profile-photo.jpg";
const BROKEN = "https://cdn.example.com/broken-profile-photo.jpg";
const GOOGLE = "https://lh3.googleusercontent.com/a/acg8example=s96-c";
const PRESET = "preset:owl_01";

function payload(
  partial: Partial<InAppNotificationPayload>
): InAppNotificationPayload {
  return {
    id: "banner-1",
    kind: NOTIFICATION_KINDS.DM_MESSAGE,
    title: "Mina sent a message",
    body: "On my way",
    avatarInitial: "M",
    showAvatar: true,
    createdAt: 1,
    durationMs: 4000,
    routeData: {
      type: NOTIFICATION_KINDS.DM_MESSAGE,
      conversationId: "conv-1",
    },
    ...partial,
  };
}

function LocationProbe() {
  const location = useLocation();
  return createElement("div", {
    "data-testid": "location",
    "data-path": `${location.pathname}${location.search}`,
  });
}

describe("in-app notification banner avatar", () => {
  const bannerSrc = readFileSync(
    join(process.cwd(), "src/components/notifications/InAppNotificationBanner.tsx"),
    "utf8",
  );
  let reactRoot: Root | null = null;

  afterEach(() => {
    reactRoot?.unmount();
    reactRoot = null;
    document.body.innerHTML = "";
    dismissInAppNotification();
    vi.useRealTimers();
  });

  async function renderBanner(notification: InAppNotificationPayload) {
    const host = document.createElement("div");
    document.body.appendChild(host);
    reactRoot = createRoot(host);
    await act(async () => {
      reactRoot!.render(
        createElement(
          MemoryRouter,
          { initialEntries: ["/"] },
          createElement(LocationProbe),
          createElement(InAppNotificationBanner, { notification }),
        ),
      );
    });
    return host;
  }

  it("does not derive an initial or subscribe from the banner", () => {
    expect(bannerSrc).not.toContain("charAt(");
    expect(bannerSrc).not.toContain("avatarInitial");
    expect(bannerSrc).not.toContain("deterministicEchoPresetForIdentity");
    expect(bannerSrc).not.toContain("subscribeInAppNotifications");
    expect(bannerSrc).not.toContain("supabase");
    expect(bannerSrc).toContain('aria-label="Dismiss notification"');
    expect(bannerSrc).toContain("handleTap");
    expect(bannerSrc).toContain("h-10 w-10");
    expect(bannerSrc).toContain("bg-[var(--surface)]");
    expect(bannerSrc).toContain("app-dark:shadow-");
  });

  it("shows a photo, a stored preset, or an empty circle", async () => {
    const photo = await renderBanner(payload({ avatarUrl: PHOTO }));
    expect(photo.querySelector("img")?.getAttribute("src")).toBe(PHOTO);
    expect(photo.querySelector("[data-in-app-banner-avatar-empty]")).toBeNull();
    expect(photo.textContent).toContain("Mina sent a message");

    reactRoot?.unmount();
    const preset = await renderBanner(payload({ id: "banner-preset", avatarUrl: PRESET }));
    expect(preset.querySelector("img")?.getAttribute("src")).toContain("owl_01");
    expect(preset.querySelector("[data-in-app-banner-avatar-empty]")).toBeNull();

    reactRoot?.unmount();
    const google = await renderBanner(
      payload({ id: "banner-google", avatarUrl: GOOGLE, title: "Mina sent a message" }),
    );
    const googleEmpty = google.querySelector("[data-in-app-banner-avatar-empty]");
    expect(googleEmpty).toBeTruthy();
    expect(googleEmpty?.textContent).toBe("");
    expect(google.innerHTML).not.toContain("googleusercontent.com");
    expect(google.innerHTML).not.toContain(">M<");

    reactRoot?.unmount();
    const missing = await renderBanner(
      payload({ id: "banner-missing", avatarUrl: undefined, avatarInitial: "M" }),
    );
    const missingEmpty = missing.querySelector("[data-in-app-banner-avatar-empty]");
    expect(missingEmpty).toBeTruthy();
    expect(missingEmpty?.textContent).toBe("");
    expect(missing.innerHTML).not.toContain(">M<");
    expect(missing.textContent).toContain("On my way");

    reactRoot?.unmount();
    const broken = await renderBanner(
      payload({ id: "banner-broken", avatarUrl: BROKEN, avatarInitial: "M" }),
    );
    expect(broken.querySelector("img")?.getAttribute("src")).toBe(BROKEN);
    await act(async () => {
      broken.querySelector("img")?.dispatchEvent(new Event("error"));
    });
    const brokenEmpty = broken.querySelector("[data-in-app-banner-avatar-empty]");
    expect(brokenEmpty).toBeTruthy();
    expect(brokenEmpty?.textContent).toBe("");
    expect(broken.innerHTML).not.toContain(">M<");
    expect(broken.textContent).toContain("Mina sent a message");

    reactRoot?.unmount();
    const textOnly = await renderBanner(
      payload({
        id: "banner-text",
        kind: NOTIFICATION_KINDS.EVENT_REMINDER,
        title: "Event reminder",
        showAvatar: false,
        avatarInitial: "E",
        routeData: undefined,
      }),
    );
    expect(textOnly.querySelector("[data-in-app-banner-avatar-empty]")).toBeNull();
    expect(textOnly.querySelector("img")).toBeNull();
    expect(textOnly.textContent).toContain("Event reminder");
  });

  it("opens the notification route and dismisses from the existing control", async () => {
    showInAppNotification({
      ...payload({ id: "banner-open" }),
      createdAt: undefined,
      durationMs: 60_000,
    });
    const host = await renderBanner(payload({ id: "banner-open" }));
    const banner = host.querySelector("[role='button']");
    await act(async () => {
      banner?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(host.querySelector("[data-testid='location']")?.getAttribute("data-path")).toContain(
      "conv-1",
    );
    expect(getActiveInAppNotification()).toBeNull();

    showInAppNotification({
      ...payload({ id: "banner-dismiss", showAvatar: false }),
      createdAt: undefined,
      durationMs: 60_000,
    });
    reactRoot?.unmount();
    const dismissHost = await renderBanner(
      payload({ id: "banner-dismiss", showAvatar: false }),
    );
    const dismiss = dismissHost.querySelector("button[aria-label='Dismiss notification']");
    await act(async () => {
      dismiss?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(getActiveInAppNotification()).toBeNull();
  });

  it("keeps the existing auto-dismiss timeout", () => {
    vi.useFakeTimers();
    showInAppNotification({
      ...payload({ id: "banner-timeout", showAvatar: false }),
      createdAt: undefined,
      durationMs: 4000,
    });
    expect(getActiveInAppNotification()?.id).toBe("banner-timeout");
    vi.advanceTimersByTime(3999);
    expect(getActiveInAppNotification()?.id).toBe("banner-timeout");
    vi.advanceTimersByTime(1);
    expect(getActiveInAppNotification()).toBeNull();
  });
});
