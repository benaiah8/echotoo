import { describe, expect, it } from "vitest";
import { applyPostPatch, preserveViewerLocalFeedFields } from "./applyPostPatch";
import {
  authoritativeUpdatedAt,
  compareContentSnapshots,
  contentTimestampMicros,
  serverPostAcknowledgement,
} from "./contentFreshness";
import { mergeUiCriticalPostFields } from "./mergeUiCriticalPostFields";

const addis = {
  discovery_place_id: 344979,
  discovery_country_code: "ET",
  discovery_label: "Addis Ababa",
  discovery_timezone: "Africa/Addis_Ababa",
};
const hawassa = {
  discovery_place_id: 335035,
  discovery_country_code: "ET",
  discovery_label: "Hawassa",
  discovery_timezone: "Africa/Addis_Ababa",
};
const cleared = {
  discovery_place_id: null,
  discovery_country_code: null,
  discovery_label: null,
  discovery_timezone: null,
};
const t1 = "2026-12-17T09:00:00.100000+00:00";
const t1SameInstant = "2026-12-17T09:00:00.100000Z";
const t2 = "2026-12-17T09:00:00.100001+00:00";
const t3 = "2026-12-17T09:00:01.000000+00:00";

function intermediate(): Record<string, unknown> {
  return {
    id: "post-1",
    caption: "other device",
    selected_dates: ["2026-07-15T18:00:00.000Z"],
    author_id: "previous-owner",
    author: {
      id: "profile-old",
      username: "old",
      display_name: "Old",
      avatar_url: null,
    },
    first_image_url: "other.png",
    media_order: [{ kind: "image", url: "other.png" }],
    like_count: 1,
    is_liked: false,
    updated_at: t2,
    ...hawassa,
  };
}

function known(): Record<string, unknown> {
  return {
    id: "post-1",
    caption: "Addis evening",
    selected_dates: ["2027-02-15T18:00:00.000Z"],
    author_id: "owner",
    author: {
      id: "profile-owner",
      username: "owner",
      display_name: "Owner",
      avatar_url: null,
    },
    media_order: [{ kind: "image", url: "owner/post/new.png" }],
    like_count: 4,
    is_liked: true,
    updated_at: t2,
    ...addis,
  };
}

describe("content snapshot ordering", () => {
  it("keeps microseconds distinct", () => {
    const earlier = contentTimestampMicros(t1);
    const later = contentTimestampMicros(t2);
    expect(earlier).not.toBeNull();
    expect(later! - earlier!).toBe(1n);
    expect(contentTimestampMicros(t1)).toBe(contentTimestampMicros(t1SameInstant));
    expect(compareContentSnapshots(t1, t2)).toBe("incoming-newer");
    expect(compareContentSnapshots(t2, t1)).toBe("incoming-older");
    expect(compareContentSnapshots(t1, t1SameInstant)).toBe("equal");
  });

  it("does not let an older complete city replace a newer assignment", () => {
    const current = applyPostPatch(known(), serverPostAcknowledgement({
      ...addis,
      updated_at: t2,
      caption: "Addis evening",
    }));
    const stale = preserveViewerLocalFeedFields(
      {
        id: "post-1",
        caption: "Hawassa evening",
        selected_dates: ["2026-07-15T18:00:00.000Z"],
        author_id: "previous-owner",
        media_order: [{ kind: "image", url: "owner/post/old.png" }],
        like_count: 1,
        is_liked: true,
        updated_at: t1,
        ...hawassa,
      },
      current
    );
    expect(stale.discovery_label).toBe("Addis Ababa");
    expect(stale.discovery_place_id).toBe(344979);
    expect(stale.caption).toBe("Addis evening");
    expect(stale.selected_dates).toEqual(["2027-02-15T18:00:00.000Z"]);
    expect(stale.author_id).toBe("owner");
    expect(stale.media_order).toEqual([{ kind: "image", url: "owner/post/new.png" }]);
    expect(stale.updated_at).toBe(t2);
    expect(stale.like_count).toBe(4);
  });

  it("keeps the newer city when a response omits the geographic group", () => {
    const merged = preserveViewerLocalFeedFields(
      { id: "post-1", caption: "Addis evening", updated_at: t1 },
      known()
    );
    expect(merged.discovery_label).toBe("Addis Ababa");
    expect(merged.caption).toBe("Addis evening");
  });

  it("accepts an authoritative clear and a genuinely newer snapshot", () => {
    const clearedRow = preserveViewerLocalFeedFields(
      {
        id: "post-1",
        caption: null,
        updated_at: t3,
        ...cleared,
      },
      known()
    );
    expect(clearedRow.caption).toBeNull();
    expect(clearedRow.discovery_label).toBeNull();
    expect(clearedRow.discovery_place_id).toBeNull();
    expect(clearedRow.updated_at).toBe(t3);

    const moved = mergeUiCriticalPostFields(known(), {
      id: "post-1",
      caption: "Hawassa evening",
      like_count: 9,
      updated_at: t3,
      ...hawassa,
    });
    expect(moved.discovery_label).toBe("Hawassa");
    expect(moved.caption).toBe("Hawassa evening");
    expect(moved.like_count).toBe(9);
  });

  it("orders two successive mutations when their responses arrive reversed", () => {
    const first = applyPostPatch(
      { id: "post-1", caption: "first", updated_at: t1, ...hawassa },
      { caption: "second", updated_at: t2, ...addis }
    );
    const lateFirst = preserveViewerLocalFeedFields(
      { id: "post-1", caption: "first", updated_at: t1, ...hawassa },
      first
    );
    const third = preserveViewerLocalFeedFields(
      { id: "post-1", caption: "third", updated_at: t3, ...hawassa },
      lateFirst
    );
    expect(lateFirst.caption).toBe("second");
    expect(lateFirst.discovery_label).toBe("Addis Ababa");
    expect(third.caption).toBe("third");
    expect(third.discovery_label).toBe("Hawassa");
  });

  it("does not let an equal timestamp replace a successful mutation with different content", () => {
    const mutated = applyPostPatch(known(), {
      caption: "saved caption",
      updated_at: t2,
    });
    const { media_order: _media, ...withoutMedia } = mutated;
    const sameInstant = preserveViewerLocalFeedFields(
      {
        id: "post-1",
        caption: "contradictory",
        media_order: [{ kind: "image", url: "missing-before.png" }],
        updated_at: t2,
        ...hawassa,
      },
      withoutMedia
    );
    expect(sameInstant.caption).toBe("saved caption");
    expect(sameInstant.discovery_label).toBe("Addis Ababa");
    expect(sameInstant.media_order).toEqual([{ kind: "image", url: "missing-before.png" }]);
  });

  it("does not treat a missing timestamp as a newer snapshot", () => {
    const stamped = known();
    const lightweight = preserveViewerLocalFeedFields(
      { id: "post-1", caption: "cached caption", ...hawassa },
      stamped
    );
    expect(lightweight.caption).toBe("Addis evening");
    expect(lightweight.discovery_label).toBe("Addis Ababa");
    expect(lightweight.updated_at).toBe(t2);

    const legacy = preserveViewerLocalFeedFields(
      { id: "post-1", caption: "cached caption" } as Record<string, unknown>,
      { id: "post-1", caption: "older cache", ...addis } as Record<string, unknown>
    );
    expect(legacy.caption).toBe("cached caption");
    expect(legacy.discovery_label).toBe("Addis Ababa");
  });

  it("does not mix a partial city into a newer or older snapshot", () => {
    const partial = preserveViewerLocalFeedFields(
      { id: "post-1", updated_at: t3, discovery_place_id: 335035 },
      known()
    );
    expect(partial.discovery_place_id).toBe(344979);
    expect(partial.discovery_label).toBe("Addis Ababa");
  });

  it("keeps engagement on its own contract", () => {
    const merged = mergeUiCriticalPostFields(known(), {
      id: "post-1",
      caption: "old",
      like_count: null,
      is_liked: null,
      updated_at: t1,
      ...hawassa,
    });
    expect(merged.caption).toBe("Addis evening");
    expect(merged.like_count).toBe(4);
    expect(merged.is_liked).toBe(true);
  });

  it("keeps an owner edit when a delayed intermediate snapshot still carries an older stamp", () => {
    const cached = { ...known(), caption: "original", updated_at: t1 };
    const edited = applyPostPatch(cached, {
      caption: "owner edit",
      selected_dates: ["2027-03-01T18:00:00.000Z"],
      first_image_url: "owner/post/final.png",
      has_images: true,
      image_count: 1,
      ...serverPostAcknowledgement({
        updated_at: t3,
        caption: "owner edit",
        selected_dates: ["2027-03-01T18:00:00.000Z"],
        author_id: "owner",
        ...addis,
      }),
    });
    const delayed = preserveViewerLocalFeedFields(intermediate(), edited);
    expect(edited.updated_at).toBe(t3);
    expect(delayed.caption).toBe("owner edit");
    expect(delayed.selected_dates).toEqual(["2027-03-01T18:00:00.000Z"]);
    expect(delayed.discovery_label).toBe("Addis Ababa");
    expect(delayed.author_id).toBe("owner");
    expect(delayed.author).toMatchObject({ id: "profile-owner" });
    expect(delayed.first_image_url).toBe("owner/post/final.png");
    expect(delayed.media_order).toEqual([{ kind: "image", url: "owner/post/new.png" }]);
  });

  it("keeps a reviewer edit when the republish response carries the final stamp", () => {
    const edited = applyPostPatch(
      { ...known(), updated_at: t1 },
      {
        caption: "admin edit",
        selected_dates: ["2027-03-01T18:00:00.000Z"],
        first_image_url: "admin/final.png",
        has_images: true,
        image_count: 1,
        media_order: [{ kind: "image", url: "admin/final.png" }],
        updated_at: t3,
        ...addis,
      }
    );
    const delayed = preserveViewerLocalFeedFields(intermediate(), edited);
    expect(edited.updated_at).toBe(t3);
    expect(delayed.caption).toBe("admin edit");
    expect(delayed.selected_dates).toEqual(["2027-03-01T18:00:00.000Z"]);
    expect(delayed.discovery_label).toBe("Addis Ababa");
    expect(delayed.media_order).toEqual([{ kind: "image", url: "admin/final.png" }]);
    expect(delayed.updated_at).toBe(t3);
  });

  it("keeps a reviewer author transfer when the response carries the final stamp", () => {
    const transferred = applyPostPatch(
      { ...known(), updated_at: t1, author_id: "old-author" },
      {
        author_id: "new-author",
        updated_at: t3,
        author: {
          id: "profile-new",
          username: "new",
          display_name: "New",
          avatar_url: null,
        },
      }
    );
    const delayed = preserveViewerLocalFeedFields(intermediate(), transferred);
    expect(transferred.updated_at).toBe(t3);
    expect(delayed.author_id).toBe("new-author");
    expect(delayed.author).toMatchObject({ id: "profile-new" });
  });

  it("keeps a legacy media edit ahead of an earlier snapshot because republish already returned its stamp", () => {
    const edited = applyPostPatch(
      {
        ...known(),
        updated_at: t1,
        first_image_url: "old.png",
        media_order: [{ kind: "image", url: "old.png" }],
      },
      {
        caption: "owner edit",
        first_image_url: "final.png",
        has_images: true,
        image_count: 1,
        ...serverPostAcknowledgement({
          updated_at: t3,
          caption: "owner edit",
          ...addis,
        }),
      }
    );
    const delayed = preserveViewerLocalFeedFields(intermediate(), edited);
    expect(edited.updated_at).toBe(t3);
    expect(delayed.caption).toBe("owner edit");
    expect(delayed.first_image_url).toBe("final.png");
    expect(delayed.media_order).toEqual([{ kind: "image", url: "old.png" }]);
  });

  it("keeps a legacy media write when that update returns its own stamp", () => {
    const edited = applyPostPatch(known(), {
      caption: "owner edit",
      first_image_url: "final.png",
      media_order: [{ kind: "image", url: "final.png" }],
      updated_at: t3,
    });
    const delayed = preserveViewerLocalFeedFields(intermediate(), edited);
    expect(delayed.caption).toBe("owner edit");
    expect(delayed.first_image_url).toBe("final.png");
    expect(delayed.media_order).toEqual([{ kind: "image", url: "final.png" }]);
    expect(delayed.updated_at).toBe(t3);
  });

  it("does not let an engagement update move the content stamp", () => {
    const liked = applyPostPatch(known(), { viewerLiked: true, likesDelta: 1 });
    expect(liked.updated_at).toBe(t2);
    expect(liked.like_count).toBe(5);
    const older = preserveViewerLocalFeedFields(
      { ...intermediate(), updated_at: t1, like_count: 1, is_liked: false },
      liked
    );
    expect(older.caption).toBe("Addis evening");
    expect(older.updated_at).toBe(t2);
    expect(older.like_count).toBe(5);
  });

  it("copies only a server timestamp string from a mutation response", () => {
    expect(serverPostAcknowledgement({
      updated_at: t3,
      caption: "from server",
      ...addis,
    })).toMatchObject({ updated_at: t3, caption: "from server", discovery_label: "Addis Ababa" });
    expect(authoritativeUpdatedAt({ updated_at: new Date(t3) })).toEqual({});
    expect(serverPostAcknowledgement({ caption: "no stamp" }).updated_at).toBeUndefined();
  });
});
