import { createContext, useContext, type ReactNode } from "react";

export type CreateFlowActivation = "presentation" | "operational";

const CreateFlowActivationContext = createContext<CreateFlowActivation>(
  "operational",
);

export function CreateFlowActivationProvider({
  value,
  children,
}: {
  value: CreateFlowActivation;
  children: ReactNode;
}) {
  return (
    <CreateFlowActivationContext.Provider value={value}>
      {children}
    </CreateFlowActivationContext.Provider>
  );
}

/** Operational unless a swipe preview explicitly opts into presentation. */
export function useCreateFlowActivation(): CreateFlowActivation {
  return useContext(CreateFlowActivationContext);
}
