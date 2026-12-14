/**
 * The Create pane element. The routed composer portals into it so a swipe
 * and the committed route share one screen position.
 */
let slot: HTMLElement | null = null;
const listeners = new Set<() => void>();

export function registerCreatePaneSlot(node: HTMLElement | null): void {
  if (slot === node) return;
  slot = node;
  for (const listener of listeners) listener();
}

export function getCreatePaneSlot(): HTMLElement | null {
  return slot;
}

export function subscribeCreatePaneSlot(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
