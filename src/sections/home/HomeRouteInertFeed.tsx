/**
 * Diagnostic-only Home route feed stand-in.
 * Mounts with HomePage, may read one accepted feed snapshot, and never
 * mounts ProgressiveFeed, Post, or Event rails.
 */

import { useEffect, useState } from "react";
import { getPublicFeed } from "../../api/queries/getPublicFeed";
import { HOME_FEED_FIRST_PAGE } from "../../lib/homeFeedConstants";
import {
  HomeInertFeedList,
  HOME_HOST_INERT_PLACEHOLDER_COUNT,
} from "./HomeInertFeedPlaceholder";

export default function HomeRouteInertFeed({
  initialCount,
}: {
  initialCount?: number;
}) {
  const [count, setCount] = useState(
    Math.max(initialCount ?? 0, HOME_FEED_FIRST_PAGE),
  );

  useEffect(() => {
    if ((initialCount ?? 0) > 0) return;
    let cancelled = false;
    void getPublicFeed({ limit: HOME_FEED_FIRST_PAGE })
      .then((items) => {
        if (cancelled) return;
        setCount(Math.max(items.length, HOME_FEED_FIRST_PAGE));
      })
      .catch(() => {
        if (!cancelled) setCount(HOME_HOST_INERT_PLACEHOLDER_COUNT);
      });
    return () => {
      cancelled = true;
    };
  }, [initialCount]);

  return <HomeInertFeedList count={count} marker="home-route-inert" />;
}
