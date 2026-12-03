import { afterEach, describe, expect, it, vi } from "vitest";
import { Paths } from "../router/Paths";
import {
  captureCreateReturnLocation,
  CREATE_RETURN_LOCATION_STATE_KEY,
  isEligibleCreateReturnPath,
  parseCreateReturnLocationFromState,
  resolveCreateLeaveDestination,
  withCreateReturnLocationState,
} from "./createFlowReturnLocation";
import { appHomePath, WEB_APP_HOME_PATH } from "./webAppRouting";

describe("createFlowReturnLocation", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("accepts Home, People, Messages, own Profile; rejects Create and external", () => {
    expect(isEligibleCreateReturnPath(WEB_APP_HOME_PATH)).toBe(true);
    expect(isEligibleCreateReturnPath("/people")).toBe(true);
    expect(isEligibleCreateReturnPath("/messages")).toBe(true);
    expect(isEligibleCreateReturnPath(Paths.profileMe)).toBe(true);
    expect(isEligibleCreateReturnPath("/u/me")).toBe(true);
    expect(isEligibleCreateReturnPath("/messages/abc-uuid")).toBe(true);
    expect(isEligibleCreateReturnPath(Paths.create)).toBe(false);
    expect(isEligibleCreateReturnPath(Paths.createFinalize)).toBe(false);
    expect(isEligibleCreateReturnPath("https://evil.example")).toBe(false);
    expect(isEligibleCreateReturnPath("/login")).toBe(false);
  });

  it("captures tab origins and null for cold Create", () => {
    expect(
      captureCreateReturnLocation({ pathname: Paths.profileMe })
    ).toEqual({
      pathname: Paths.profileMe,
      search: "",
      hash: "",
    });
    expect(
      captureCreateReturnLocation({
        pathname: "/people",
        search: "?x=1",
        hash: "#h",
      })
    ).toEqual({ pathname: "/people", search: "?x=1", hash: "#h" });
    expect(
      captureCreateReturnLocation({ pathname: Paths.create })
    ).toBeNull();
    expect(
      captureCreateReturnLocation({ pathname: Paths.createFinalize })
    ).toBeNull();
  });

  it("parses and validates Router state; invalid → null / Home leave", () => {
    expect(
      parseCreateReturnLocationFromState({
        [CREATE_RETURN_LOCATION_STATE_KEY]: { pathname: "/u/me" },
      })
    ).toEqual({ pathname: "/u/me", search: "", hash: "" });

    expect(
      parseCreateReturnLocationFromState({
        [CREATE_RETURN_LOCATION_STATE_KEY]: {
          pathname: "https://evil.example/phish",
        },
      })
    ).toBeNull();

    expect(
      parseCreateReturnLocationFromState({
        [CREATE_RETURN_LOCATION_STATE_KEY]: { pathname: Paths.create },
      })
    ).toBeNull();

    expect(resolveCreateLeaveDestination(null)).toEqual({
      pathname: appHomePath(),
      search: "",
      hash: "",
    });
    expect(resolveCreateLeaveDestination(undefined).pathname).toBe(
      appHomePath()
    );

    expect(
      resolveCreateLeaveDestination({
        [CREATE_RETURN_LOCATION_STATE_KEY]: { pathname: "/people" },
      })
    ).toEqual({ pathname: "/people", search: "", hash: "" });
  });

  it("preserves createReturnLocation across withCreateReturnLocationState", () => {
    const prev = {
      [CREATE_RETURN_LOCATION_STATE_KEY]: {
        pathname: "/u/me",
        search: "",
        hash: "",
      },
      other: 1,
    };
    const next = withCreateReturnLocationState(prev);
    expect(next?.[CREATE_RETURN_LOCATION_STATE_KEY]).toEqual({
      pathname: "/u/me",
      search: "",
      hash: "",
    });
    expect(next?.other).toBe(1);
  });
});
