import { beforeEach, describe, expect, it } from "vitest";
import {
  __resetPeopleGroupsOpenIntentForTests,
  consumePeopleGroupsOpenIntent,
  getPeopleGroupsOpenIntentEpoch,
  requestPeopleGroupsOpen,
} from "./peopleGroupsOpenIntentStore";

describe("peopleGroupsOpenIntentStore", () => {
  beforeEach(() => {
    __resetPeopleGroupsOpenIntentForTests();
  });

  it("request then consume returns true once", () => {
    expect(consumePeopleGroupsOpenIntent()).toBe(false);
    requestPeopleGroupsOpen();
    expect(getPeopleGroupsOpenIntentEpoch()).toBeGreaterThan(0);
    expect(consumePeopleGroupsOpenIntent()).toBe(true);
    expect(consumePeopleGroupsOpenIntent()).toBe(false);
  });

  it("normal reopen without request does not force Groups", () => {
    expect(consumePeopleGroupsOpenIntent()).toBe(false);
    expect(getPeopleGroupsOpenIntentEpoch()).toBe(0);
  });
});
