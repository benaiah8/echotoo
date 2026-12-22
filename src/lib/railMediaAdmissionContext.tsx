import React, { createContext, useContext } from "react";
import {
  railCardAdmitsMedia,
  type RailMediaWindow,
} from "./railMediaAdmission";

type RailMediaAdmissionState = {
  hostVisible: boolean;
  railNearViewport: boolean;
  window: RailMediaWindow;
};

const RailMediaAdmissionContext = createContext<RailMediaAdmissionState | null>(
  null,
);

const RailCardIndexContext = createContext<number | null>(null);

export function RailMediaAdmissionProvider({
  value,
  children,
}: {
  value: RailMediaAdmissionState;
  children: React.ReactNode;
}) {
  return (
    <RailMediaAdmissionContext.Provider value={value}>
      {children}
    </RailMediaAdmissionContext.Provider>
  );
}

export function RailCardIndexProvider({
  index,
  children,
}: {
  index: number;
  children: React.ReactNode;
}) {
  return (
    <RailCardIndexContext.Provider value={index}>
      {children}
    </RailCardIndexContext.Provider>
  );
}

/** True when no rail admission provider is present (messages, unused rails). */
export function useRailCardMediaAdmitted(): boolean {
  const rail = useContext(RailMediaAdmissionContext);
  const index = useContext(RailCardIndexContext);
  if (!rail || index == null) return true;
  return railCardAdmitsMedia({
    hostVisible: rail.hostVisible,
    railNearViewport: rail.railNearViewport,
    index,
    window: rail.window,
  });
}
