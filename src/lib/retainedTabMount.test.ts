import { describe, expect, it } from "vitest";
import {
  EMPTY_RETAINED_MOUNTS,
  nextRetainedMountState,
  requiredRetainedMount,
  retainedOwnerKey,
} from "./retainedTabMount";

describe("retained tab mount", () => {
  it("starts Home without People, Messages, or Profile", () => {
    const required = requiredRetainedMount({
      activeTab: "home",
      mountHome: true,
      tabsCovered: false,
    });
    const mounted = nextRetainedMountState(
      EMPTY_RETAINED_MOUNTS,
      "user-a",
      "user-a",
      required,
    );
    expect(mounted).toEqual({
      home: true,
      people: false,
      messages: false,
      profile: false,
    });
  });

  it("direct People entry does not mount Home", () => {
    const mounted = nextRetainedMountState(
      EMPTY_RETAINED_MOUNTS,
      "user-a",
      "user-a",
      requiredRetainedMount({
        activeTab: "people",
        mountHome: true,
        tabsCovered: false,
      }),
    );
    expect(mounted.people).toBe(true);
    expect(mounted.home).toBe(false);
    expect(mounted.messages).toBe(false);
    expect(mounted.profile).toBe(false);
  });

  it("keeps a visited tab mounted after leaving it", () => {
    const afterPeople = nextRetainedMountState(
      EMPTY_RETAINED_MOUNTS,
      "user-a",
      "user-a",
      requiredRetainedMount({
        activeTab: "people",
        mountHome: true,
        tabsCovered: false,
      }),
    );
    const backHome = nextRetainedMountState(
      afterPeople,
      "user-a",
      "user-a",
      requiredRetainedMount({
        activeTab: "home",
        mountHome: true,
        tabsCovered: false,
      }),
    );
    expect(backHome.people).toBe(true);
    expect(backHome.home).toBe(true);
  });

  it("mounts Home when Create covers the tabs", () => {
    const mounted = nextRetainedMountState(
      { home: false, people: true, messages: false, profile: false },
      "user-a",
      "user-a",
      requiredRetainedMount({
        activeTab: "home",
        mountHome: true,
        tabsCovered: true,
      }),
    );
    expect(mounted.home).toBe(true);
    expect(mounted.people).toBe(true);
  });

  it("does not mount account trees while the session is unresolved", () => {
    const mounted = nextRetainedMountState(
      { home: true, people: true, messages: false, profile: false },
      "guest",
      "guest",
      requiredRetainedMount({
        activeTab: "people",
        mountHome: true,
        tabsCovered: false,
        accountSurfacesReady: false,
      }),
      true,
    );
    expect(mounted).toEqual({
      home: false,
      people: false,
      messages: false,
      profile: false,
    });
  });

  it("does not mount Home while the splash still withholds it", () => {
    const mounted = nextRetainedMountState(
      EMPTY_RETAINED_MOUNTS,
      "guest",
      "guest",
      requiredRetainedMount({
        activeTab: "home",
        mountHome: false,
        tabsCovered: false,
      }),
    );
    expect(mounted.home).toBe(false);
  });

  it("keeps retained trees on a same-user token refresh", () => {
    const retained = {
      home: true,
      people: true,
      messages: true,
      profile: false,
    };
    const mounted = nextRetainedMountState(
      retained,
      retainedOwnerKey("user-a"),
      retainedOwnerKey("user-a"),
      requiredRetainedMount({
        activeTab: "home",
        mountHome: true,
        tabsCovered: false,
      }),
    );
    expect(mounted).toEqual(retained);
  });

  it("mounts a slide destination without mounting the tab between", () => {
    expect(
      requiredRetainedMount({
        activeTab: "home",
        mountHome: true,
        tabsCovered: false,
        slideTo: "messages",
      }),
    ).toEqual({
      home: true,
      people: false,
      messages: true,
      profile: false,
    });
  });

  it("drops the previous account's trees except the current route", () => {
    const mounted = nextRetainedMountState(
      { home: true, people: true, messages: true, profile: true },
      retainedOwnerKey("user-a"),
      retainedOwnerKey("user-b"),
      requiredRetainedMount({
        activeTab: "messages",
        mountHome: true,
        tabsCovered: false,
      }),
    );
    expect(mounted).toEqual({
      home: false,
      people: false,
      messages: true,
      profile: false,
    });
  });

  it("treats guest and authenticated owners as different trees", () => {
    expect(retainedOwnerKey(null)).toBe("guest");
    expect(retainedOwnerKey("user-a")).toBe("user-a");
    const mounted = nextRetainedMountState(
      { home: true, people: false, messages: false, profile: false },
      "guest",
      "user-a",
      requiredRetainedMount({
        activeTab: "home",
        mountHome: true,
        tabsCovered: false,
      }),
    );
    expect(mounted.home).toBe(true);
    expect(mounted.people).toBe(false);
  });
});
