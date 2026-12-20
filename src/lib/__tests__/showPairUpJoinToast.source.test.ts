import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(__dirname, "../..");

function readSrc(rel: string): string {
  return readFileSync(resolve(root, rel), "utf8");
}

describe("showPairUpJoinToast Duo confirmation panel", () => {
  const pair = readSrc("lib/showPairUpJoinToast.tsx");
  const copy = readSrc("pages/people/peopleUiCopy.ts");
  const toast = readSrc("components/social/SocialActionToast.tsx");
  const host = readSrc("lib/showSocialActionToast.tsx");
  const overlay = readSrc("pages/people/MatchDeckOverlay.tsx");
  const openPlan = readSrc("lib/showOpenPlanJoinToast.tsx");
  const group = readSrc("lib/showGroupUpRequestToast.tsx");

  it("uses continuous Duo sentence with shared typography and yellow link", () => {
    expect(pair).toContain('variant: "duo"');
    expect(copy).toContain(
      'joinToastTitle: "You and others are interested in this event"'
    );
    expect(copy).toContain('joinToastExplore: "see who\'s interested"');
    expect(toast).toContain("PiArrowUpRight");
    expect(toast).toContain("text-[var(--brand-readable)]");
    expect(toast).toContain('DUO_SENTENCE =');
    expect(toast).toContain('", "');
    expect(toast).toContain("data-social-action-toast-duo-link");
    expect(toast).not.toContain("PiArrowRight");
  });

  it("uses outlined trash + larger glyphs and compact 40px faces", () => {
    expect(pair).toContain("PiTrash");
    expect(pair).toContain("PiNotePencil");
    expect(pair).toContain("size={18}");
    expect(pair).not.toContain("PiTrashSimple");
    expect(toast).toContain("PiInfo");
    expect(toast).toContain("size={20}");
    expect(toast).toContain('DUO_FACE = "box-content h-8 w-8 p-1 -m-1"');
    expect(toast).toContain('DUO_ACTION_H = "box-content h-8 py-1 -my-1"');
    expect(toast).toContain("gap-5");
    expect(toast).toContain("bg-red-500/[0.10]");
    expect(toast).toContain("bg-neutral-950 text-white");
    expect(toast).toContain("app-dark:bg-white app-dark:text-neutral-950");
    expect(toast).toContain("data-social-action-toast-duo-trash");
    expect(toast).toContain("data-social-action-toast-duo-add-note");
    expect(toast).toContain("data-social-action-toast-duo-info");
    expect(pair).toContain("requestPeopleDuoOpen");
    expect(pair).toContain("retainedNavigate(Paths.people)");
  });

  it("preserves disclosure pause, X dismiss, and People Duo intent", () => {
    expect(toast).toContain("bottom-[calc(100%+8px)]");
    expect(toast).toContain("social-action-toast-close");
    expect(toast).toContain("absolute left-1/2 top-0 z-20");
    expect(host).toContain("onDisclosureOpenChange");
    expect(host).toContain("pauseSocialActionDismissTimer");
    expect(overlay).toContain("consumePeopleDuoOpenIntent");
    expect(overlay).toContain('setActiveScope("my_plans")');
  });

  it("does not change Open Plan or Group toast variants", () => {
    expect(openPlan).not.toContain('variant: "duo"');
    expect(group).toContain('variant: "compact"');
    expect(group).not.toContain('variant: "duo"');
  });
});
