/**
 * @vitest-environment jsdom
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act } from "react";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import ChooserPillAvatar from "../../components/create/ChooserPillAvatar";
import PeoplePairUpLauncher from "../../pages/people/PeoplePairUpLauncher";
import type { PairUpCandidate } from "./types";

const rootDir = join(__dirname, "../..");
const GOOGLE = "https://lh3.googleusercontent.com/a/acg8example=s96-c";
const PHOTO = "https://cdn.example.com/real-profile-photo.jpg";
const PRESET = "preset:owl_01";

function read(rel: string): string {
  return readFileSync(join(rootDir, rel), "utf8");
}

function candidate(partial: Partial<PairUpCandidate>): PairUpCandidate {
  return {
    opportunity_id: "opp-1",
    source_post_id: "post-1",
    creator_id: "creator-1",
    description: null,
    discoverable_until: "",
    created_at: "",
    display_name: "Mina",
    username: "mina",
    avatar_url: null,
    profile_photos: [],
    echo_preset: null,
    expressed_by_me: false,
    profile_id: "profile-1",
    bio: null,
    source_caption: null,
    source_type: "hangout",
    source_created_at: null,
    source_selected_dates: null,
    source_is_recurring: null,
    source_recurrence_days: null,
    ...partial,
  };
}

function installLauncherDom() {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  }));
  const pill = document.createElement("div");
  pill.id = "bottom-tab";
  const messages = document.createElement("button");
  messages.setAttribute("aria-label", "tab-3");
  pill.appendChild(messages);
  document.body.appendChild(pill);
}

describe("avatar letter fallback phase 2", () => {
  const launcher = read("pages/people/PeoplePairUpLauncher.tsx");
  const pill = read("components/create/ChooserPillAvatar.tsx");
  let reactRoot: Root | null = null;

  afterEach(() => {
    reactRoot?.unmount();
    reactRoot = null;
    document.body.innerHTML = "";
    vi.unstubAllGlobals();
  });

  it("does not assign a new Echo or draw an initial", () => {
    for (const source of [launcher, pill]) {
      expect(source).not.toContain("deterministicEchoPresetForIdentity");
      expect(source).not.toContain("resolveDisplayEchoPreset");
      expect(source).not.toContain("resolvePeopleFeedEchoPreset");
      expect(source).not.toContain("charAt(");
      expect(source).not.toContain("supabase");
    }
    expect(launcher).toContain("onOpen?.()");
    expect(launcher).toContain("aria-label={peopleUiCopy.matchDeck}");
    expect(read("components/create/CreateChooserPanel.tsx")).toContain(
      "onClick={() => selected && onContinue(selected)}",
    );
  });

  it("shows a chooser photo, stored preset, or empty circle", () => {
    const photo = renderToStaticMarkup(
      createElement(ChooserPillAvatar, { url: PHOTO, name: "Mina", userId: "chooser-photo" }),
    );
    expect(photo).toContain(PHOTO);
    expect(photo).not.toContain('data-chooser-pill-avatar-empty="true"');

    const echo = renderToStaticMarkup(
      createElement(ChooserPillAvatar, { url: PRESET, name: "Mina" }),
    );
    expect(echo).toContain("owl_01");
    expect(echo).not.toContain('data-chooser-pill-avatar-empty="true"');

    const google = renderToStaticMarkup(
      createElement(ChooserPillAvatar, { url: GOOGLE, name: "Mina", userId: "chooser-google" }),
    );
    expect(google).toContain('data-chooser-pill-avatar-empty="true"');
    expect(google).not.toContain("googleusercontent.com");
    expect(google).not.toContain("owl_");
    expect(google).not.toContain(">M<");

    const empty = renderToStaticMarkup(
      createElement(ChooserPillAvatar, { url: null, name: "Mina" }),
    );
    expect(empty).toContain('data-chooser-pill-avatar-empty="true"');
    expect(empty).not.toContain(">M<");
  });

  async function renderLauncher(
    row: PairUpCandidate,
    onOpen: () => void,
  ): Promise<HTMLElement> {
    installLauncherDom();
    const host = document.createElement("div");
    document.body.appendChild(host);
    reactRoot = createRoot(host);
    await act(async () => {
      reactRoot!.render(
        createElement(PeoplePairUpLauncher, {
          candidates: [row],
          viewer: {
            userId: "viewer-1",
            avatarUrl: null,
            displayName: "Viewer",
          },
          hasCandidates: true,
          onOpen,
        }),
      );
    });
    return host;
  }

  it("shows a launcher photo and still opens the deck", async () => {
    const onOpen = vi.fn();
    const host = await renderLauncher(
      candidate({
        profile_photos: [PHOTO],
        avatar_url: GOOGLE,
        echo_preset: PRESET,
        display_name: "Mina",
      }),
      onOpen,
    );
    expect(host.innerHTML).toContain(PHOTO);
    expect(host.innerHTML).not.toContain("googleusercontent.com");
    const button = host.querySelector("button[aria-label='People']");
    expect(button).toBeTruthy();
    await act(async () => {
      button?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("shows a stored launcher Echo and ignores a Google letter image", async () => {
    const host = await renderLauncher(
      candidate({
        profile_photos: [GOOGLE],
        avatar_url: GOOGLE,
        echo_preset: PRESET,
        display_name: "Mina",
      }),
      () => {},
    );
    expect(host.innerHTML).toContain("owl_01");
    expect(host.innerHTML).not.toContain("googleusercontent.com");
    expect(host.innerHTML).not.toContain(">M<");
  });

  it("uses a neutral launcher circle when photo and Echo are missing", async () => {
    const host = await renderLauncher(
      candidate({
        profile_photos: [],
        avatar_url: GOOGLE,
        echo_preset: null,
        display_name: "Mina",
        creator_id: "creator-without-echo",
      }),
      () => {},
    );
    expect(host.innerHTML).toContain('data-pair-up-launcher-avatar-empty="true"');
    expect(host.innerHTML).not.toContain("googleusercontent.com");
    expect(host.innerHTML).not.toContain("owl_");
    expect(host.innerHTML).not.toContain(">M<");
    expect(host.innerHTML).toContain("aria-label=\"People\"");
  });
});
