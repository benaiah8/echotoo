/**
 * People comment composer — caption / See post → Post Detail (Discover/Duo).
 * Composer stays mounted under Post Detail; draft is preserved.
 */
import { createElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { readFileSync } from "node:fs";
import { join } from "node:path";

vi.mock("../../components/ui/BottomDrawer", () => ({
  default: ({ children, open }: { children?: unknown; open?: boolean }) =>
    open
      ? createElement("div", { "data-test-drawer": "true" }, children as never)
      : null,
}));

vi.mock("../../lib/supabaseClient", () => ({
  supabase: {
    auth: {
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: () => {} } },
      }),
    },
  },
}));

import PeopleCommentComposerOverlay from "../../components/people/PeopleCommentComposerOverlay";
import { RetainedRouteSignals } from "../retainedTabRoute";
import {
  canSeePostFromCommentComposer,
  closePeopleCommentComposer,
  isPeopleCommentComposerOpen,
  openPeopleCommentComposer,
  type PeopleCommentComposerContext,
} from "./peopleCommentComposerStore";
import { peopleUiCopy } from "../../pages/people/peopleUiCopy";

const root = join(__dirname, "../..");

function read(rel: string): string {
  return readFileSync(join(root, rel), "utf8");
}

function baseCtx(
  overrides: Partial<PeopleCommentComposerContext> = {},
): PeopleCommentComposerContext {
  return {
    surface: "discover",
    opportunityId: "opp-1",
    sourcePostId: "post-1",
    recipientUserId: "user-1",
    displayName: "Alex",
    identitySource: { user_id: "user-1", display_name: "Alex" },
    caption: "Trail run",
    scheduleLabel: "Today",
    scheduleLabelKind: "today",
    sourceType: "hangout",
    expressedByMe: false,
    ...overrides,
  };
}

function renderOverlay(initialPath = "/people") {
  return renderToStaticMarkup(
    createElement(
      MemoryRouter,
      { initialEntries: [initialPath] },
      createElement(RetainedRouteSignals, null, createElement(PeopleCommentComposerOverlay)),
    ),
  );
}

describe("canSeePostFromCommentComposer", () => {
  it("allows hangout and experience with a post id", () => {
    expect(canSeePostFromCommentComposer("post-1", "hangout")).toBe(true);
    expect(canSeePostFromCommentComposer("post-2", "experience")).toBe(true);
  });

  it("rejects missing type or empty post id", () => {
    expect(canSeePostFromCommentComposer("post-1", null)).toBe(false);
    expect(canSeePostFromCommentComposer("", "hangout")).toBe(false);
    expect(canSeePostFromCommentComposer("   ", "experience")).toBe(false);
  });
});

describe("peopleCommentComposerSeePost", () => {
  beforeEach(() => {
    closePeopleCommentComposer();
  });

  it("navigates to Post Detail without closing the composer", () => {
    const overlay = read("components/people/PeopleCommentComposerOverlay.tsx");
    expect(overlay).toContain("navigateToPostDetailInApp");
    expect(overlay).toContain("canSeePostFromCommentComposer");
    expect(overlay).toContain("onSeePost={seePostHandler}");
    expect(overlay).toContain("blurActiveEditableFirst");
    expect(overlay).toContain("usePostDetailRouteOpen");
    expect(overlay).toContain("COMPOSER_COVERED_BY_POST_DETAIL_PORTAL");
    expect(overlay).toContain("z-[110] pointer-events-none");
    expect(overlay).toContain("data-people-comment-composer-covered");
    // handleSeePost must navigate without closing (send/cancel still close).
    const seePostFn = overlay.match(
      /const handleSeePost = useCallback\(\(\) => \{[\s\S]*?\}, \[/,
    )?.[0];
    expect(seePostFn).toBeTruthy();
    expect(seePostFn).toContain("navigateToPostDetailInApp");
    expect(seePostFn).toContain("blurActiveEditableFirst");
    expect(seePostFn).not.toContain("closePeopleCommentComposer");
    expect(overlay).toContain(
      "Keep composer mounted + draft; Post Detail stacks above",
    );
    expect(overlay).not.toContain("routeDuoCommentTap");
    expect(overlay).not.toMatch(/get_my_duo_comment|fetch\(/);
  });

  it("caption present → clickable caption, no duplicate See post control", () => {
    const cases: Array<Partial<PeopleCommentComposerContext>> = [
      { surface: "discover", presentation: "compose", sourceType: "hangout" },
      {
        surface: "discover",
        presentation: "sent",
        sentBody: "Hi there",
        sourceType: "experience",
      },
      { surface: "duo", presentation: "compose", sourceType: "experience" },
      {
        surface: "duo",
        presentation: "sent",
        sentBody: "Looking forward",
        sourceType: "hangout",
      },
    ];

    for (const partial of cases) {
      closePeopleCommentComposer();
      openPeopleCommentComposer(baseCtx(partial));
      const html = renderOverlay();
      expect(html).toContain(
        'data-people-composer-context-caption-action="true"',
      );
      expect(html).toContain("Trail run");
      expect(html).not.toContain(
        'data-people-composer-context-see-post="true"',
      );
      expect(html).not.toContain('data-people-see-post="true"');
    }
  });

  it("empty caption → See post fallback when source is valid", () => {
    openPeopleCommentComposer(
      baseCtx({
        caption: "",
        surface: "discover",
        presentation: "compose",
        sourceType: "hangout",
      }),
    );
    const html = renderOverlay();
    expect(html).toContain('data-people-composer-context-see-post="true"');
    expect(html).toContain('data-people-see-post="true"');
    expect(html).toContain(peopleUiCopy.deckSeePost);
    expect(html).not.toContain(
      'data-people-composer-context-caption-action="true"',
    );
  });

  it("hides caption action and See post when sourceType is missing", () => {
    openPeopleCommentComposer(
      baseCtx({
        surface: "duo",
        presentation: "compose",
        sourceType: null,
      }),
    );
    const html = renderOverlay();
    expect(html).not.toContain(
      'data-people-composer-context-caption-action="true"',
    );
    expect(html).not.toContain('data-people-composer-context-see-post="true"');
    expect(html).not.toContain('data-people-see-post="true"');
    // Caption still renders as plain text.
    expect(html).toContain("Trail run");
    expect(html).toContain('data-people-composer-context-caption="true"');
  });

  it("marks composer covered under Post Detail path without clearing store", () => {
    openPeopleCommentComposer(baseCtx());
    const html = renderOverlay("/hangout/post-1");
    expect(html).toContain('data-people-comment-composer-covered="true"');
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('data-people-comment-composer="true"');
    expect(isPeopleCommentComposerOpen()).toBe(true);
  });

  it("does not change send or Duo routing contracts", () => {
    const overlay = read("components/people/PeopleCommentComposerOverlay.tsx");
    const send = read("lib/people/peopleCommentComposerSend.ts");
    expect(overlay).toContain("sendPeopleContextComment");
    expect(overlay).toContain("commentComposerSend");
    expect(overlay).toContain("commentComposerCancel");
    expect(send).toContain("sendDuoComment");
    expect(send).not.toContain("sendSharedPostMessage");
    expect(overlay).not.toContain("routeDuoCommentTap");
  });
});
