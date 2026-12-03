import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { formatFeedEngageCount } from "./formatFeedEngageCount";
import { socialGroupFaceStableWidthClassName } from "./socialActionUi";

function read(rel: string) {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

describe("PostActions feed polish", () => {
  it("orders Like → Comment → Rating → Share with no Save or RSVP in the row", () => {
    const actions = read("src/components/ui/PostActions.tsx");
    const likeIdx = actions.indexOf("<LikeButton");
    const commentIdx = actions.indexOf("ref={commentButtonRef}");
    const ratingIdx = actions.indexOf("<PostRatingChip");
    const shareIdx = actions.indexOf("onClick={handleShareClick}");

    expect(likeIdx).toBeGreaterThan(-1);
    expect(commentIdx).toBeGreaterThan(likeIdx);
    expect(ratingIdx).toBeGreaterThan(commentIdx);
    expect(shareIdx).toBeGreaterThan(ratingIdx);
    expect(actions).not.toContain("<SaveButton");
    expect(actions).not.toContain("RSVPComponent");
    expect(actions).toContain("ENABLE_POST_LIKES");
    expect(actions).toContain("data-post-actions-engage");
    expect(actions).toContain('data-post-actions-row="single"');
    expect(actions).toContain("<PostRatingModal");
  });

  it("packs Share with engage; social column reserved; Share outside clip", () => {
    const actions = read("src/components/ui/PostActions.tsx");
    expect(actions).toContain("data-post-actions-regions");
    expect(actions).toContain("grid-cols-[minmax(0,1fr)_auto]");
    expect(actions).toContain("data-post-actions-social");
    expect(actions).toContain("data-post-actions-share");
    expect(actions).toContain("data-post-actions-engage-leading");
    expect(actions).toContain("overflow-x-clip");
    // Engage packs left — do not flex-grow leading (that pushed Share onto Duo).
    expect(actions).toContain(
      'className="flex min-h-9 min-w-0 items-center justify-start gap-2 max-[360px]:gap-1 sm:gap-2.5"',
    );
    expect(actions).toContain(
      'className="flex min-h-9 min-w-0 shrink items-center justify-start gap-2 overflow-x-clip max-[360px]:gap-1 sm:gap-2.5"',
    );
    expect(actions).not.toContain("flex-1 items-center justify-start gap-2 overflow-x-clip");
    const leading = actions.indexOf("data-post-actions-engage-leading");
    const share = actions.indexOf("data-post-actions-share");
    expect(share).toBeGreaterThan(leading);
    expect(actions).not.toContain("ml-auto flex min-h-9 min-w-0 shrink-0");
    expect(actions).not.toContain("flex-1 items-center justify-between");
    expect(actions).not.toContain("hidden min-[360px]:flex");
    expect(actions).not.toContain("min-[360px]:hidden");
    expect(actions.match(/<SocialActionCluster/g)?.length).toBe(1);
  });

  it("uses modest fixed engage icons with tight icon→count gaps", () => {
    const actions = read("src/components/ui/PostActions.tsx");
    expect(actions).toContain("const FEED_ENGAGE_ICON_PX = 22");
    expect(actions).toContain("[&_svg]:h-[22px] [&_svg]:w-[22px]");
    expect(actions).toContain("max-[359px]:[&_svg]:h-5");
    expect(actions).toContain("min-h-9");
    expect(actions).toContain("gap-0.5");
    expect(actions).toContain("!gap-0.5");
    expect(actions).toContain("compactCount");
    expect(actions).toContain("formatFeedEngageCount");
    expect(actions).toContain("tabular-nums");
    expect(actions).not.toContain("countBadge");
    expect(actions).not.toContain("CORNER_COUNT");
  });

  it("LikeButton keeps compactCount API without corner badges", () => {
    const like = read("src/components/ui/LikeButton.tsx");
    expect(like).toContain("compactCount");
    expect(like).not.toContain("countBadge");
    expect(like).not.toContain("CORNER_COUNT_CLASS");
  });
});

describe("formatFeedEngageCount", () => {
  it("keeps small counts exact and abbreviates large ones", () => {
    expect(formatFeedEngageCount(0)).toBe("0");
    expect(formatFeedEngageCount(9)).toBe("9");
    expect(formatFeedEngageCount(99)).toBe("99");
    expect(formatFeedEngageCount(999)).toBe("999");
    expect(formatFeedEngageCount(1000)).toBe("1k");
    expect(formatFeedEngageCount(1500)).toBe("1.5k");
    expect(formatFeedEngageCount(12_000)).toBe("12k");
    expect(formatFeedEngageCount(1_000_000)).toBe("1m");
  });
});

describe("Group surface presentation", () => {
  it("Feed uses icon presentation; Detail dock restores labeled Group", () => {
    const group = read("src/components/social/SocialGroupPill.tsx");
    const cluster = read("src/components/social/SocialActionCluster.tsx");
    const duo = read("src/components/social/SocialDuoPill.tsx");
    const dock = read("src/components/detail/PostDetailSocialDock.tsx");

    expect(group).toContain("PiUsersThreeBold");
    expect(group).toContain('data-social-group-face={labeled ? "labeled" : "icon"}');
    expect(group).toContain("<span>{socialUiCopy.group}</span>");
    expect(group).toContain("aria-label");
    expect(duo).toContain("socialUiCopy.duo");

    expect(cluster).toContain('variant === "detailDock" ? "labeled" : "icon"');
    expect(dock).toContain('variant="detailDock"');

    expect(socialGroupFaceStableWidthClassName("feed", "icon")).toBe(
      "min-w-[1.75rem]",
    );
    expect(socialGroupFaceStableWidthClassName("feed", "labeled")).toBe(
      "min-w-[3.25rem]",
    );
    expect(socialGroupFaceStableWidthClassName("compact", "icon")).toBe(
      "min-w-[1.625rem]",
    );
  });

  it("Group count badge uses dark plate + light digits in dark mode", () => {
    const ui = read("src/lib/socialActionUi.ts");
    expect(ui).toContain("app-dark:bg-[#0b0b0b] app-dark:text-white");
    expect(ui).not.toContain(
      "app-dark:bg-white app-dark:text-[color:oklch(0.22_0.02_260)]",
    );
  });
});

describe("Home Feed Save under avatar", () => {
  it("mounts Save under avatar with no count; outside profile hit target", () => {
    const post = read("src/components/Post.tsx");
    expect(post).toContain("data-post-avatar-column");
    expect(post).toContain("flex w-10 shrink-0 flex-col items-center gap-0 pt-1");
    expect(post).toContain("<SaveButton");
    expect(post).toContain("showCount={false}");
    expect(post).toContain(
      'className="inline-flex min-h-9 min-w-9 shrink-0 items-center justify-center self-center"',
    );

    const col = post.indexOf("data-post-avatar-column");
    const avatarBtn = post.indexOf('role="button"', col);
    const avatar = post.indexOf("<Avatar", col);
    const save = post.indexOf("<SaveButton", col);
    const colEnd =
      post.indexOf("data-post-avatar-column") >= 0
        ? post.indexOf("{/* RIGHT:", col)
        : -1;

    expect(avatar).toBeGreaterThan(col);
    expect(save).toBeGreaterThan(avatar);
    expect(save).toBeGreaterThan(avatarBtn);
    expect(colEnd).toBeGreaterThan(save);
  });

  it("does not mount Rating under avatar; Rating lives in PostActions", () => {
    const post = read("src/components/Post.tsx");
    const actions = read("src/components/ui/PostActions.tsx");
    expect(post).not.toContain("PostRatingChip");
    expect(post).not.toContain("PostRatingModal");
    expect(actions).toContain("<PostRatingChip");
    expect(actions).toContain("<PostRatingModal");
    expect(actions).toContain("ratingEnabled ? (");
    expect(actions).toContain("setShowRatingModal(true)");
    expect(actions).toContain("ensureAuthed");
  });

  it("does not duplicate Save in PostActions", () => {
    const actions = read("src/components/ui/PostActions.tsx");
    expect(actions).not.toContain("<SaveButton");
  });
});

describe("PostFeedLocationPin soft neutral square", () => {
  it("uses soft wash fill + subtle border; no brand yellow", () => {
    const meta = read("src/components/ui/PostFeedSurfaceMeta.tsx");
    expect(meta).toContain("bg-black/[0.06]");
    expect(meta).toContain("app-dark:bg-white/15");
    expect(meta).toContain("border-black/12");
    expect(meta).toContain("app-dark:border-white/18");
    expect(meta).toContain("inline-flex h-5 w-5");
    expect(meta).not.toContain("bg-[var(--brand)]");
  });
});
