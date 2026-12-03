import { describe, expect, it } from "vitest";
import {
  messagesRouteSlice,
  profileEditRequested,
  profilePublishToken,
} from "./retainedTabRoute";

describe("retainedTabRoute slices", () => {
  it("keeps Messages idle while other bottom tabs change", () => {
    const people = messagesRouteSlice("/people", "", "a");
    const profile = messagesRouteSlice("/u/me", "", "b");
    expect(people).toBe("idle");
    expect(profile).toBe("idle");
  });

  it("changes the Messages slice when that tab or a requests deep link is current", () => {
    expect(messagesRouteSlice("/messages", "", "k")).toBe("live:/messages?#k");
    expect(messagesRouteSlice("/messages/c1", "", "k2")).toBe(
      "live:/messages/c1?#k2"
    );
    expect(messagesRouteSlice("/people", "?tab=requests", "k")).toBe(
      "idle:requests"
    );
  });

  it("keeps profile edit and publish slices quiet across unrelated hops", () => {
    expect(profileEditRequested("/people", "")).toBe(false);
    expect(profileEditRequested("/messages", "?edit=1")).toBe(false);
    expect(profileEditRequested("/u/me", "?edit=1")).toBe(true);
    expect(profilePublishToken(null, "k")).toBe("");
    expect(profilePublishToken({ fromPublish: true, postId: "p" }, "k")).toBe(
      "k:p"
    );
  });
});