import { useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Outlet } from "react-router-dom";
import { useCreateFlowExitHistoryGuard } from "../../hooks/useCreateFlowExitHistoryGuard";
import {
  CreateFlowActivationProvider,
  type CreateFlowActivation,
} from "../../lib/createFlowActivation";
import {
  getCreatePaneSlot,
  subscribeCreatePaneSlot,
} from "../../lib/createPaneSlot";
import { CreateFlowNoticeProvider } from "./CreateFlowNoticeContext";
import CreateFlowNoticeStack from "./CreateFlowNoticeStack";
import { CreatePostMediaProvider } from "./CreatePostMediaProvider";
import CreateFlowUploadNoticeBridge from "./CreateFlowUploadNoticeBridge";

function useCreatePaneSlot(): HTMLElement | null {
  return useSyncExternalStore(
    subscribeCreatePaneSlot,
    getCreatePaneSlot,
    () => null,
  );
}

function CreateFlowHistoryBoundary() {
  useCreateFlowExitHistoryGuard();
  return null;
}

/**
 * Shared layout for the entire `/create/*` wizard.
 * Presentation renders the composer without the history guard or media writes.
 * The committed route portals into the Create pane so the handoff stays one screen.
 */
export default function CreateFlowLayout({
  activation = "operational",
  children,
}: {
  activation?: CreateFlowActivation;
  children?: ReactNode;
}) {
  const slot = useCreatePaneSlot();
  const operational = activation === "operational";
  const tree = (
    <CreateFlowActivationProvider value={activation}>
      <CreatePostMediaProvider activation={activation}>
        <CreateFlowNoticeProvider>
          {operational ? <CreateFlowUploadNoticeBridge /> : null}
          {operational ? <CreateFlowHistoryBoundary /> : null}
          {children ?? <Outlet />}
          <CreateFlowNoticeStack />
        </CreateFlowNoticeProvider>
      </CreatePostMediaProvider>
    </CreateFlowActivationProvider>
  );
  if (operational && slot) return createPortal(tree, slot);
  return tree;
}
