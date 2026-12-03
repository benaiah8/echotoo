/**
 * Phase 3B.3B — Feed-scoped Home host visibility for injected horizontal rails.
 *
 * ProgressiveFeed may memoize Post row presentation across isVisible flips.
 * Rails still need an immediate hide/show signal without recreating renderItem.
 * Null context = no provider (non-Home / explicit prop owns visibility).
 */

import React, { createContext, useContext } from "react";

const HomeFeedHostVisibleContext = createContext<boolean | null>(null);

export function HomeFeedHostVisibleProvider({
  visible,
  children,
}: {
  visible: boolean;
  children: React.ReactNode;
}) {
  return (
    <HomeFeedHostVisibleContext.Provider value={visible}>
      {children}
    </HomeFeedHostVisibleContext.Provider>
  );
}

/** null when outside a Home feed provider — callers should fall back to props. */
export function useHomeFeedHostVisible(): boolean | null {
  return useContext(HomeFeedHostVisibleContext);
}
