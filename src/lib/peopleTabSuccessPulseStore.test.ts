import { beforeEach, describe, expect, it } from "vitest";
import {
  __getPeopleTabSuccessPulseForTests,
  __resetPeopleTabSuccessPulseForTests,
  getPeopleTabSuccessPulseEpoch,
  requestPeopleTabSuccessPulse,
  subscribePeopleTabSuccessPulse,
} from "./peopleTabSuccessPulseStore";

describe("peopleTabSuccessPulseStore", () => {
  beforeEach(() => {
    __resetPeopleTabSuccessPulseForTests();
  });

  it("bumps epoch once per successful request", () => {
    expect(getPeopleTabSuccessPulseEpoch()).toBe(0);
    requestPeopleTabSuccessPulse("duo");
    expect(getPeopleTabSuccessPulseEpoch()).toBe(1);
    expect(__getPeopleTabSuccessPulseForTests()?.kind).toBe("duo");
    requestPeopleTabSuccessPulse("group");
    expect(getPeopleTabSuccessPulseEpoch()).toBe(2);
    expect(__getPeopleTabSuccessPulseForTests()?.kind).toBe("group");
  });

  it("notifies subscribers without retaining extra state", () => {
    let hits = 0;
    const unsub = subscribePeopleTabSuccessPulse(() => {
      hits += 1;
    });
    requestPeopleTabSuccessPulse("open_plan");
    expect(hits).toBe(1);
    unsub();
    requestPeopleTabSuccessPulse("duo");
    expect(hits).toBe(1);
  });
});
