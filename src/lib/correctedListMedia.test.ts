import { afterEach, describe, expect, it } from "vitest";
import {
  __setCorrectedListMediaForTests,
  appliedListMediaImplementation,
  shouldUseCorrectedListMedia,
} from "./correctedListMedia";

describe("correctedListMedia", () => {
  afterEach(() => {
    __setCorrectedListMediaForTests(null);
  });

  it("uses the test override for platform-independent component tests", () => {
    __setCorrectedListMediaForTests(true);
    expect(shouldUseCorrectedListMedia()).toBe(true);
    expect(appliedListMediaImplementation()).toBe("corrected");
    __setCorrectedListMediaForTests(false);
    expect(shouldUseCorrectedListMedia()).toBe(false);
    expect(appliedListMediaImplementation()).toBe("swiper");
  });
});
