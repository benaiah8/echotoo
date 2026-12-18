/**
 * A revoked refresh token must not be treated as a new login.
 * Same-user refresh and a user-started sign-in still publish normally.
 * Network failures are not latched.
 */

export type AuthPublishDecision = "publish" | "ignore_stale_recovery";

let invalidRefreshLatched = false;
let userAuthAttempts = 0;

export function latchInvalidRefresh(): void {
  invalidRefreshLatched = true;
}

export function invalidRefreshIsLatched(): boolean {
  return invalidRefreshLatched;
}

export function clearInvalidRefreshLatch(): void {
  invalidRefreshLatched = false;
}

/** Covers overlapping email, OAuth, and native id-token attempts. */
export function beginUserAuthAttempt(): () => void {
  userAuthAttempts += 1;
  let ended = false;
  return () => {
    if (ended) return;
    ended = true;
    userAuthAttempts = Math.max(0, userAuthAttempts - 1);
  };
}

export function userAuthAttemptActive(): boolean {
  return userAuthAttempts > 0;
}

export function __resetAuthSessionRecoveryForTests(): void {
  invalidRefreshLatched = false;
  userAuthAttempts = 0;
}

export function isRefreshTokenGrant(url: string): boolean {
  return /\/token\?[^#]*grant_type=refresh_token(?:&|$)/.test(url);
}

/**
 * Only a refresh-token grant that the server definitively rejected.
 * Wrong-password and other token grants stay false.
 */
export function isDefinitiveInvalidRefreshFailure(input: {
  url: string;
  status: number;
  body: string;
}): boolean {
  if (input.status !== 400) return false;
  if (!isRefreshTokenGrant(input.url)) return false;
  const body = input.body.toLowerCase();
  return (
    body.includes("refresh_token_not_found") ||
    body.includes("invalid_grant") ||
    body.includes("invalid refresh token") ||
    body.includes("refresh token not found")
  );
}

export function decideAuthPublish(input: {
  event: string;
  hasUser: boolean;
  invalidRefreshLatched: boolean;
  userAttemptActive: boolean;
}): AuthPublishDecision {
  if (input.event !== "SIGNED_IN" || !input.hasUser) return "publish";
  if (input.invalidRefreshLatched && !input.userAttemptActive) {
    return "ignore_stale_recovery";
  }
  return "publish";
}

/** Recovery SIGNED_IN must not dismiss a login the user did not start. */
export function decideAuthModalDismiss(input: {
  event: string;
  userAttemptActive: boolean;
}): boolean {
  return input.event === "SIGNED_IN" && input.userAttemptActive;
}
