import { beforeEach, describe, expect, it } from "vitest";
import {
  __resetPeopleDuoOpenIntentForTests,
  consumePeopleDuoOpenIntent,
  getPeopleDuoOpenIntentEpoch,
  requestPeopleDuoOpen,
} from "./peopleDuoOpenIntentStore";

describe("peopleDuoOpenIntentStore", () => {
  beforeEach(() => {
    __resetPeopleDuoOpenIntentForTests();
  });

  it("request then consume returns true once", () => {
    expect(consumePeopleDuoOpenIntent()).toBe(false);
    requestPeopleDuoOpen();
    expect(getPeopleDuoOpenIntentEpoch()).toBeGreaterThan(0);
    expect(consumePeopleDuoOpenIntent()).toBe(true);
    expect(consumePeopleDuoOpenIntent()).toBe(false);
  });

  it("normal reopen without request does not force Duo", () => {
    expect(consumePeopleDuoOpenIntent()).toBe(false);
    expect(getPeopleDuoOpenIntentEpoch()).toBe(0);
  });
});
