import { describe, expect, it, beforeEach } from "vitest";
import {
  __resetAuthSessionRecoveryForTests,
  beginUserAuthAttempt,
  decideAuthModalDismiss,
  decideAuthPublish,
  isDefinitiveInvalidRefreshFailure,
  latchInvalidRefresh,
  userAuthAttemptActive,
} from "./authSessionRecovery";

describe("authSessionRecovery", () => {
  beforeEach(() => {
    __resetAuthSessionRecoveryForTests();
  });

  it("keeps a valid session and a same-user refresh publishable", () => {
    expect(
      decideAuthPublish({
        event: "SIGNED_IN",
        hasUser: true,
        invalidRefreshLatched: false,
        userAttemptActive: false,
      })
    ).toBe("publish");
    expect(
      decideAuthPublish({
        event: "TOKEN_REFRESHED",
        hasUser: true,
        invalidRefreshLatched: false,
        userAttemptActive: false,
      })
    ).toBe("publish");
  });

  it("ignores a recovered session after a definitive invalid refresh", () => {
    expect(
      decideAuthPublish({
        event: "SIGNED_IN",
        hasUser: true,
        invalidRefreshLatched: true,
        userAttemptActive: false,
      })
    ).toBe("ignore_stale_recovery");
  });

  it("accepts a fresh sign-in even after the refresh latch", () => {
    const end = beginUserAuthAttempt();
    expect(userAuthAttemptActive()).toBe(true);
    expect(
      decideAuthPublish({
        event: "SIGNED_IN",
        hasUser: true,
        invalidRefreshLatched: true,
        userAttemptActive: true,
      })
    ).toBe("publish");
    end();
    expect(userAuthAttemptActive()).toBe(false);
  });

  it("does not dismiss the login modal for a stale recovery", () => {
    expect(
      decideAuthModalDismiss({
        event: "SIGNED_IN",
        userAttemptActive: false,
      })
    ).toBe(false);
    expect(
      decideAuthModalDismiss({
        event: "SIGNED_OUT",
        userAttemptActive: true,
      })
    ).toBe(false);
  });

  it("dismisses the modal only for a sign-in this attempt started", () => {
    expect(
      decideAuthModalDismiss({
        event: "SIGNED_IN",
        userAttemptActive: true,
      })
    ).toBe(true);
  });

  it("latches refresh-token rejection and not a wrong password or a network failure", () => {
    expect(
      isDefinitiveInvalidRefreshFailure({
        url: "https://example.supabase.co/auth/v1/token?grant_type=refresh_token",
        status: 400,
        body: '{"error":"invalid_grant","error_description":"Invalid Refresh Token: Refresh Token Not Found"}',
      })
    ).toBe(true);
    expect(
      isDefinitiveInvalidRefreshFailure({
        url: "https://example.supabase.co/auth/v1/token?grant_type=password",
        status: 400,
        body: '{"error":"invalid_grant","error_description":"Invalid login credentials"}',
      })
    ).toBe(false);
    expect(
      isDefinitiveInvalidRefreshFailure({
        url: "https://example.supabase.co/auth/v1/token?grant_type=refresh_token",
        status: 0,
        body: "",
      })
    ).toBe(false);
    expect(
      isDefinitiveInvalidRefreshFailure({
        url: "https://example.supabase.co/auth/v1/token?grant_type=refresh_token",
        status: 503,
        body: "upstream connect error",
      })
    ).toBe(false);
    latchInvalidRefresh();
    expect(
      decideAuthPublish({
        event: "SIGNED_OUT",
        hasUser: false,
        invalidRefreshLatched: true,
        userAttemptActive: false,
      })
    ).toBe("publish");
  });

  it("ends one attempt without clearing a nested one", () => {
    const endOuter = beginUserAuthAttempt();
    const endInner = beginUserAuthAttempt();
    endInner();
    expect(userAuthAttemptActive()).toBe(true);
    endOuter();
    expect(userAuthAttemptActive()).toBe(false);
  });
});
