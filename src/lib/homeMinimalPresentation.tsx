/**
 * Diagnostic-only Home presentation gate.
 * Ordinary builds keep this false. Minimal-family modes suppress Home media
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
  isHomeAttentionOffIsolationMode,
  isHomeInnerScrollIsolationMode,
  isHomePostObserversOffIsolationMode,
  isHomeRailsOffIsolationMode,
  isHomeRouteInertIsolationMode,
  isHomeTopBarOffIsolationMode,
  isHostInertIsolationMode,
  isMinimalMediaIsolationMode,
  isNoKeyDetailsScrollerIsolationMode,
  isNoSwiperIsolationMode,
  isProgressiveInertIsolationMode,
  isolationModeReady,
  onIsolationModeReady,
  type IsolationMode,
} from "./iosStabilityDiagnostics";

type HomeMinimalPresentation = {
  suppress: boolean;
  pending: boolean;
  postObserversEnabled: boolean;
  attentionEnabled: boolean;
  swiperEnabled: boolean;
  keyDetailsScrollerEnabled: boolean;
};

const HomeMinimalPresentationContext = createContext<HomeMinimalPresentation>({
  suppress: false,
  pending: false,
  postObserversEnabled: true,
  attentionEnabled: true,
  swiperEnabled: true,
  keyDetailsScrollerEnabled: true,
});

function readHomeDiagnosticState(): {
  ready: boolean;
  mode: IsolationMode;
} {
  return {
    ready: isolationModeReady(),
    mode: getAppliedIsolationMode(),
  };
}

export function useHomeDiagnosticIsolation(): {
  ready: boolean;
  mode: IsolationMode;
  railsOff: boolean;
  postObserversOff: boolean;
  topBarOff: boolean;
  attentionOff: boolean;
  mediaMinimal: boolean;
  hostInert: boolean;
  routeInert: boolean;
  progressiveInert: boolean;
  innerScroll: boolean;
} {
  const [{ ready, mode }, setState] = useState(readHomeDiagnosticState);

  useEffect(
    () =>
      onIsolationModeReady(() => {
        setState(readHomeDiagnosticState());
      }),
    [],
  );

  return {
    ready,
    mode,
    // Diagnostic Home waits for the restored mode before mounting rails.
    railsOff: !ready || isHomeRailsOffIsolationMode(mode),
    postObserversOff: ready && isHomePostObserversOffIsolationMode(mode),
    topBarOff: !ready || isHomeTopBarOffIsolationMode(mode),
    attentionOff: !ready || isHomeAttentionOffIsolationMode(mode),
    mediaMinimal: !ready || isMinimalMediaIsolationMode(mode),
    hostInert: ready && isHostInertIsolationMode(mode),
    routeInert: ready && isHomeRouteInertIsolationMode(mode),
    progressiveInert: ready && isProgressiveInertIsolationMode(mode),
    innerScroll: ready && isHomeInnerScrollIsolationMode(mode),
  };
}

export function HomeMinimalPresentationProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [ready, setReady] = useState(isolationModeReady);
  const [mode, setMode] = useState(getAppliedIsolationMode);

  useEffect(
    () =>
      onIsolationModeReady(() => {
        setReady(true);
        setMode(getAppliedIsolationMode());
      }),
    [],
  );

  const pending = !ready;
  return (
    <HomeMinimalPresentationContext.Provider
      value={{
        suppress: pending || isMinimalMediaIsolationMode(mode),
        pending,
        postObserversEnabled:
          ready && !isHomePostObserversOffIsolationMode(mode),
        attentionEnabled: ready && !isHomeAttentionOffIsolationMode(mode),
        swiperEnabled: ready && !isNoSwiperIsolationMode(mode),
        keyDetailsScrollerEnabled:
          ready && !isNoKeyDetailsScrollerIsolationMode(mode),
      }}
    >
      {children}
    </HomeMinimalPresentationContext.Provider>
  );
}

export function useHomeMinimalPresentation(): HomeMinimalPresentation {
  return useContext(HomeMinimalPresentationContext);
}
