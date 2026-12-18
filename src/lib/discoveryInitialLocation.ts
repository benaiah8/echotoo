/**
 * Profile and interest setup can cover the app while discovery is classified.
 * The unresolved empty state is the one first-location invitation, so this
 * module does not open the location editor over it.
 */
let onboardingCover = false;

export function setDiscoveryOnboardingCover(covered: boolean): void {
  onboardingCover = covered;
}

export function discoveryOnboardingCover(): boolean {
  return onboardingCover;
}

export function offerInitialDiscoveryLocation(): void {
  // The empty-state invitation owns the first location step.
}

export function attachInitialDiscoveryLocation(): () => void {
  return () => undefined;
}
