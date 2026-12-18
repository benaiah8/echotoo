/**
 * One invite sheet for empty communities and later entry points.
 * It does not track referrals or assign a post location.
 */

type Listener = () => void;

let open = false;
const listeners = new Set<Listener>();

function emit(): void {
  for (const listener of listeners) listener();
}

export function inviteFriendsSheetIsOpen(): boolean {
  return open;
}

export function subscribeInviteFriendsSheet(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function openInviteFriendsSheet(): void {
  open = true;
  emit();
}

export function closeInviteFriendsSheet(): void {
  if (!open) return;
  open = false;
  emit();
}
