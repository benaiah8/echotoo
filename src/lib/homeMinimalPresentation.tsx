/**
 * Diagnostic-only Home presentation gate.
 * Ordinary builds keep this false. Minimal mode suppresses Home media
 * initialization without changing feed population or scroll ownership.
 */

import React, {
  createContext,
  useContext,
  useEffect,
  useState,
} from "react";
import {
  getAppliedIsolationMode,
  isolationModeReady,
  onIsolationModeReady,
} from "./iosStabilityDiagnostics";

type HomeMinimalPresentation = {
  suppress: boolean;
  pending: boolean;
};

const HomeMinimalPresentationContext = createContext<HomeMinimalPresentation>({
  suppress: false,
  pending: false,
});

export function HomeMinimalPresentationProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [ready, setReady] = useState(isolationModeReady);
  const [minimal, setMinimal] = useState(
    () => isolationModeReady() && getAppliedIsolationMode() === "minimal",
  );

  useEffect(
    () =>
      onIsolationModeReady(() => {
        setReady(true);
        setMinimal(getAppliedIsolationMode() === "minimal");
      }),
    [],
  );

  const pending = !ready;
  return (
    <HomeMinimalPresentationContext.Provider
      value={{ suppress: pending || minimal, pending }}
    >
      {children}
    </HomeMinimalPresentationContext.Provider>
  );
}

export function useHomeMinimalPresentation(): HomeMinimalPresentation {
  return useContext(HomeMinimalPresentationContext);
}
